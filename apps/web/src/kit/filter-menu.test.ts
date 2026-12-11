import { Effect, Predicate } from "effect";
import type { Scope } from "effect";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { FilterMenu, FilterMenuEvents, filterItems } from "./filter-menu.ts";
import type { FilterMenuItem } from "./filter-menu.ts";

const items: readonly FilterMenuItem[] = [
  { value: "todo", label: "Todo" },
  { value: "progress", label: "In Progress" },
  { value: "review", label: "In Review" },
  { value: "done", label: "Done" },
];

const props = {
  label: "Change Status",
  placeholder: "Change Status…",
  items,
  selected: "progress",
  emptyText: "No Status matches",
};

const input = HtmlLocator.role("combobox", { name: "Change Status" });
const option = (name: string) => HtmlLocator.role("option", { name });

/** An element with the class inside the option with the name. */
const inside = (name: string, className: string) =>
  Locator.inside(option(name), Locator.className(className));

// A Scene step throws when its expectation fails, so a scene that runs
// without throwing passed.
const scene = (effect: Effect.Effect<void, never, Scope.Scope>) => () => {
  Effect.runSync(Effect.scoped(effect));
};

// The menu focuses its input as it opens; a Scene settles that by hand.
const open = Effect.map(HtmlScene.make(FilterMenu, props), (s) =>
  s.resolve(HtmlCommand.Focus, { found: true })
);

/** The elements, by ref name, that the pending Commands focus. */
const focusing = (
  pending: readonly { readonly command: { readonly args: unknown } }[]
) =>
  pending.map(({ command: { args } }) =>
    Predicate.hasProperty(args, "ref") &&
    Predicate.hasProperty(args.ref, "name")
      ? args.ref.name
      : undefined
  );

/** Pretends the main pointer is a finger, as on a phone. */
const touchScreen = () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(pointer: coarse)",
  }));
};

describe(filterItems, () => {
  it("keeps items that contain every typed word", () => {
    expect(
      filterItems(items, "in rev").map((item) => item.value)
    ).toStrictEqual(["review"]);
    expect(filterItems(items, "  ")).toBe(items);
  });
});

describe(FilterMenu, () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("opens on the current value and moves with j and k", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* open;
          s.expect(option("In Progress"))
            .toHaveAttribute("aria-selected", "true")
            .keydown(input, "j")
            .expect(option("In Review"))
            .toHaveAttribute("aria-selected", "true")
            .keydown(input, "k")
            .keydown(input, "k")
            .expect(option("Todo"))
            .toHaveAttribute("aria-selected", "true");
        })
      )
    ).not.toThrow();
  });

  it("picks the highlighted item with Enter", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* open;
          s.keydown(input, "ArrowDown")
            .keydown(input, "Enter")
            .emitted(FilterMenuEvents.Picked({ value: "review" }));
        })
      )
    ).not.toThrow();
  });

  it("picks by number while the filter is empty", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* open;
          s.keydown(input, "4").emitted(
            FilterMenuEvents.Picked({ value: "done" })
          );
        })
      )
    ).not.toThrow();
  });

  it("filters as you type and keeps the first match highlighted", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* open;
          s.type(input, "rev")
            // A parent that looks items up hears what was typed.
            .emitted(FilterMenuEvents.Filtered({ filter: "rev" }))
            .expect(option("In Review"))
            .toHaveAttribute("aria-selected", "true")
            .expect(option("Todo"))
            .toBeAbsent()
            .keydown(input, "Enter")
            .emitted(FilterMenuEvents.Picked({ value: "review" }));
        })
      )
    ).not.toThrow();
  });

  it("keeps Tab and Shift+Tab inside the menu", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* open;
          s.keydown(input, "Tab")
            .expectDefaultPrevented()
            .keydown(input, "Tab", { shift: true })
            .expectDefaultPrevented()
            .expect(option("In Progress"))
            .toHaveAttribute("aria-selected", "true");
        })
      )
    ).not.toThrow();
  });

  it("focuses its input with a mouse or keyboard", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(FilterMenu, props);
          s.check(({ pending }) => {
            expect(focusing(pending)).toStrictEqual(["FilterMenuInput"]);
          }).resolve(HtmlCommand.Focus, { found: true });
        })
      )
    ).not.toThrow();
  });

  it("focuses the menu, not its input, on a touch screen", () => {
    touchScreen();

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(FilterMenu, props);
          s.check(({ pending }) => {
            expect(focusing(pending)).toStrictEqual(["FilterMenuDialog"]);
          })
            .resolve(HtmlCommand.Focus, { found: true })
            // The same keys work from the menu.
            .keydown(HtmlLocator.role("dialog"), "j")
            .expect(option("In Review"))
            .toHaveAttribute("aria-selected", "true");
        })
      )
    ).not.toThrow();
  });

  it("focuses its input on a touch screen when typing comes first", () => {
    touchScreen();

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(FilterMenu, {
            ...props,
            focusInputOnTouch: true,
          });

          s.check(({ pending }) => {
            expect(focusing(pending)).toStrictEqual(["FilterMenuInput"]);
          }).resolve(HtmlCommand.Focus, { found: true });
        })
      )
    ).not.toThrow();
  });

  it("draws each item's icon in a box every item shares", () => {
    const withIcons: readonly FilterMenuItem[] = [
      {
        value: "progress",
        label: "In Progress",
        icon: { _tag: "Status", category: "in_progress" },
      },
      {
        value: "urgent",
        label: "Urgent",
        icon: { _tag: "Priority", priority: "1" },
      },
      { value: "work", label: "Work" },
    ];

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(FilterMenu, {
            ...props,
            items: withIcons,
          });

          s.resolve(HtmlCommand.Focus, { found: true })
            // The icon stays out of the option's name.
            .expect(inside("In Progress", "menu-icon"))
            .toHaveAttribute("data-category", "in_progress")
            .expect(inside("In Progress", "status-icon"))
            .toExist()
            .expect(inside("Urgent", "priority-icon"))
            .toHaveAttribute("data-priority", "1")
            // An item without one keeps an empty box, so labels line up.
            .expect(inside("Work", "menu-icon"))
            .toExist()
            .expect(inside("Work", "status-icon"))
            .toBeAbsent();
        })
      )
    ).not.toThrow();
  });

  it("draws no icon box when no item has an icon", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* open;
          s.expect(inside("Todo", "menu-icon")).toBeAbsent();
        })
      )
    ).not.toThrow();
  });

  it("asks to close on Escape", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* open;
          s.keydown(input, "Escape").emitted(FilterMenuEvents.Closed());
        })
      )
    ).not.toThrow();
  });
});
