import { Effect, Option, Schema } from "effect";
import { Command, Component } from "effect/ui";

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
