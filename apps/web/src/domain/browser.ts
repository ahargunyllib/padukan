import { Effect, Option, Schema } from "effect";
import { Command, Component, Mount } from "effect/ui";

import { defaultDisplay, Display } from "./issue-view.ts";

/** Opens a Provider page in a new tab. */
export const OpenInNewTab = Command.make(
  "web/OpenInNewTab",
  { args: { url: Schema.String } },
  ({ url }) =>
    Effect.sync(() => {
      globalThis.open(url, "_blank", "noopener,noreferrer");

      return Component.noop;
    })
);

/**
 * Puts text on the clipboard. Succeeds with whether it worked: the browser
 * can refuse, such as on a page without focus.
 */
export const CopyText = Command.make(
  "web/CopyText",
  { args: { text: Schema.String } },
  ({ text }) =>
    Effect.tryPromise(async () => {
      await globalThis.navigator.clipboard.writeText(text);
    }).pipe(Effect.match({ onFailure: () => false, onSuccess: () => true }))
);

/** What `⌘C` put on the clipboard. */
export const KeyCopy = Schema.Literals([
  "selection",
  "text",
  "nothing",
  "failed",
]);

export type KeyCopy = typeof KeyCopy.Type;

/**
 * What `⌘C` does once a View has taken the key: text selected on the page
 * is copied as the browser would, so selecting still copies. Without a
 * selection, `text` is copied, or `nothing` happens when it is `null`.
 */
export const CopyOnKey = Command.make(
  "web/CopyOnKey",
  { args: { text: Schema.NullOr(Schema.String) } },
  ({ text }) =>
    Effect.tryPromise(async (): Promise<KeyCopy> => {
      const selected = globalThis.getSelection()?.toString() ?? "";

      if (selected !== "") {
        await globalThis.navigator.clipboard.writeText(selected);

        return "selection";
      }

      if (text === null) {
        return "nothing";
      }

      await globalThis.navigator.clipboard.writeText(text);

      return "text";
    }).pipe(Effect.orElseSucceed((): KeyCopy => "failed"))
);

/** The element focused before an overlay opened. `null` means the page itself. */
let focusBeforeOverlay: HTMLElement | null = null;

const insideOverlay = (target: EventTarget | null) =>
  target instanceof Element && target.closest(".overlay") !== null;

/**
 * Remembers the last element focused outside any overlay, so closing an
 * overlay can hand focus back to whatever opened it. Called once by main.ts.
 */
export const trackFocusOutsideOverlays = (document: Document) => {
  document.addEventListener("focusin", (event) => {
    if (!insideOverlay(event.target) && event.target instanceof HTMLElement) {
      focusBeforeOverlay = event.target;
    }
  });
  // Focus left for the page itself, such as a click on a row. Opening an
  // overlay makes the page inert, which blurs too; that one is kept.
  document.addEventListener("focusout", (event) => {
    const leftForPage =
      event.relatedTarget === null &&
      event.target instanceof Element &&
      !insideOverlay(event.target) &&
      event.target.closest("[inert]") === null;

    if (leftForPage) {
      focusBeforeOverlay = null;
    }
  });
};

/** Whether an anchor's `rel` has the `external` token. */
const isExternalLink = (anchor: HTMLAnchorElement) =>
  anchor.relList.contains("external");

/**
 * The link a click leaves the app through in this tab: a same-origin
 * `rel="external"` link the Worker answers, such as sign-in or connecting a
 * Provider. Other sites, new tabs and modified clicks don't count.
 */
const leavingLink = (event: MouseEvent): HTMLAnchorElement | undefined => {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    !(event.target instanceof Element)
  ) {
    return undefined;
  }

  const anchor = event.target.closest("a[href]");

  if (
    !(anchor instanceof HTMLAnchorElement) ||
    !isExternalLink(anchor) ||
    anchor.hasAttribute("download") ||
    (anchor.target !== "" && anchor.target !== "_self") ||
    anchor.origin !== globalThis.location.origin
  ) {
    return undefined;
  }

  return anchor;
};

/**
 * Marks a link busy once it is clicked to leave the app, so the button shows
 * it is loading while the Worker redirects to Google or a Provider. A second
 * click on a busy link does nothing. Coming back with the browser's back
 * button can restore the page from its cache, so `pageshow` clears the marks.
 * Called once by main.ts.
 */
export const markLeavingLinks = (document: Document) => {
  const busy = new Set<HTMLAnchorElement>();

  document.addEventListener("click", (event) => {
    const anchor = leavingLink(event);

    if (anchor === undefined) {
      return;
    }

    if (busy.has(anchor)) {
      event.preventDefault();

      return;
    }

    busy.add(anchor);
    anchor.setAttribute("aria-busy", "true");
  });

  globalThis.addEventListener("pageshow", () => {
    for (const anchor of busy) {
      anchor.removeAttribute("aria-busy");
    }

    busy.clear();
  });
};

/** Gives focus back to where it was before an overlay opened. */
export const RestoreFocus = Command.make("web/RestoreFocus", { args: {} }, () =>
  Effect.sync(() => {
    const target = focusBeforeOverlay;

    // After the next render, which lifts `inert` from the page; an inert
    // element ignores focus().
    globalThis.requestAnimationFrame(() => {
      if (target?.isConnected === true) {
        target.focus();
      }
    });

    return Component.noop;
  })
);

/**
 * Makes a skip link move focus to its `#id` target, or else to the page's
 * `main`. The Router takes a same-page `#hash` click and only scrolls, so
 * the link handles its own click first.
 */
export const SkipLink = Mount.make("SkipLink", {}, (link: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const onClick = (event: MouseEvent) => {
        const id = link.getAttribute("href")?.replace(/^#/u, "") ?? "";

        const target =
          (id === ""
            ? null
            : globalThis.document.querySelector(`#${CSS.escape(id)}`)) ??
          globalThis.document.querySelector("main");

        if (!(target instanceof HTMLElement)) {
          return;
        }

        event.preventDefault();

        if (!target.hasAttribute("tabindex")) {
          target.setAttribute("tabindex", "-1");
        }

        target.focus();
        target.scrollIntoView({ block: "start" });
      };

      link.addEventListener("click", onClick);

      return onClick;
    }),
    (onClick) =>
      Effect.sync(() => {
        link.removeEventListener("click", onClick);
      })
  ).pipe(Effect.andThen(Effect.never), Effect.as(Component.noop))
);

const DISPLAY_KEY = "padukan.display";

const decodeDisplay = Schema.decodeUnknownOption(
  Schema.fromJsonString(Display)
);

/**
 * The Display this browser used last. Storage can be missing or blocked
 * (a private window, a test), so anything unreadable gives the default.
 */
export const loadDisplay = (storage: Storage | undefined): Display => {
  try {
    const saved = storage?.getItem(DISPLAY_KEY);

    return saved === null || saved === undefined
      ? defaultDisplay
      : Option.getOrElse(decodeDisplay(saved), () => defaultDisplay);
  } catch {
    return defaultDisplay;
  }
};

/** Remembers the Display in this browser, so My Issues opens the same way. */
export const SaveDisplay = Command.make(
  "web/SaveDisplay",
  { args: { display: Display } },
  ({ display }) =>
    Effect.sync(() => {
      try {
        globalThis.localStorage.setItem(DISPLAY_KEY, JSON.stringify(display));
      } catch {
        // Blocked storage only costs the next visit its Display.
      }

      return Component.noop;
    })
);
