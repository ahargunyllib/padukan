import { Effect } from "effect";
import type { Scope } from "effect";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { describe, expect, it } from "vite-plus/test";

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

// A Scene step throws when its expectation fails, so a scene that runs
// without throwing passed.
const scene = (effect: Effect.Effect<void, never, Scope.Scope>) => () => {
  Effect.runSync(Effect.scoped(effect));
};

// The menu focuses its input as it opens; a Scene settles that by hand.
const open = Effect.map(HtmlScene.make(FilterMenu, props), (s) =>
  s.resolve(HtmlCommand.Focus, { found: true })
);

describe(filterItems, () => {
  it("keeps items that contain every typed word", () => {
    expect(
      filterItems(items, "in rev").map((item) => item.value)
    ).toStrictEqual(["review"]);
    expect(filterItems(items, "  ")).toBe(items);
  });
});

describe(FilterMenu, () => {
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
