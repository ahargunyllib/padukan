import type { Issue, Source } from "@padukan/domain";
import { ConnectionId, IssueId, SourceId } from "@padukan/domain";
import { Cause, DateTime, Effect, Option } from "effect";
import type { Scope } from "effect";
import { AsyncResult } from "effect/reactivity";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { describe, expect, it } from "vite-plus/test";

import { FilterMenu, FilterMenuEvents } from "#kit/filter-menu";

import {
  CommandPaletteEvents,
  CommandPaletteMessage,
  CommandPaletteNoDeps,
  issueItem,
  LoadRecent,
  recentItems,
  searchArgs,
  sourcesEmptyText,
  sourcesPage,
  topItems,
} from "./command-palette.ts";
import type { PalettePage } from "./command-palette.ts";

const bank: Issue = {
  id: IssueId.make("00000000-0000-4000-8000-000000000012"),
  connectionId: ConnectionId.make("00000000-0000-4000-8000-000000000101"),
  sourceId: SourceId.make("00000000-0000-4000-8000-000000000201"),
  sourceName: "Engineering",
  key: "ENG-12",
  title: "Call the bank",
  url: Option.none(),
  status: { externalId: "todo", name: "Todo", category: "todo", position: 1 },
  assignee: "identity",
  priority: Option.none(),
  dueOn: Option.none(),
  updatedAt: DateTime.makeUnsafe(Date.UTC(2026, 11, 10)),
  unread: false,
  snooze: Option.none(),
};

const grouping: PalettePage = {
  id: "grouping",
  title: "Group by",
  items: [
    { value: "grouping:priority", label: "Group by Priority", group: "View" },
    { value: "grouping:none", label: "Turn off grouping", group: "View" },
  ],
  selected: "grouping:none",
};

const commands = [
  { value: "page:grouping", label: "Group by…", group: "View" },
  { value: "help", label: "Keyboard shortcuts", group: "General" },
];

const props = { commands, pages: [grouping] };

const source = (name: string, followed: boolean): Source => ({
  id: SourceId.make(
    `00000000-0000-4000-8000-0000000003${followed ? "01" : "02"}`
  ),
  connectionId: ConnectionId.make("00000000-0000-4000-8000-000000000101"),
  name,
  key: Option.none(),
  followed,
});

// A Scene step throws when its expectation fails, so a scene that runs
// without throwing passed.
const scene = (effect: Effect.Effect<void, never, Scope.Scope>) => () => {
  Effect.runSync(Effect.scoped(effect));
};

describe(searchArgs, () => {
  it("searches once two letters are typed", () => {
    expect(searchArgs(" b ")).toBeUndefined();
    expect(searchArgs(" bank ")).toStrictEqual({ query: { q: "bank" } });
  });
});

describe(issueItem, () => {
  it("shows the key before the title, and the Status and Source after", () => {
    expect(issueItem(bank)).toStrictEqual({
      value: `issue:${bank.id}`,
      prefix: "ENG-12",
      label: "Call the bank",
      hint: "Todo · Engineering",
      group: "Issues",
    });
  });
});

describe(topItems, () => {
  it("shows a page's items under its command only while something is typed", () => {
    expect(topItems(commands, [grouping], "")).toBe(commands);
    expect(
      topItems(commands, [grouping], "prio").map((item) => item.value)
    ).toStrictEqual([
      "page:grouping",
      "grouping:priority",
      "grouping:none",
      "help",
    ]);
  });
});

describe(recentItems, () => {
  it("lists the recently viewed Issues until the search starts", () => {
    expect(recentItems([bank], "").map((item) => item.group)).toStrictEqual([
      "Recent",
    ]);
    expect(recentItems([bank], "b")).toHaveLength(1);
    expect(recentItems([bank], "ba")).toStrictEqual([]);
  });
});

describe(sourcesPage, () => {
  it("lists Followed Sources first", () => {
    expect(
      sourcesPage([source("Website", false), source("Mobile", true)]).items.map(
        (item) => [item.label, item.hint]
      )
    ).toStrictEqual([
      ["Mobile", "Followed"],
      ["Website", undefined],
    ]);
  });
});

describe(sourcesEmptyText, () => {
  it("says the Sources are loading, or failed, instead of nothing matching", () => {
    expect(sourcesEmptyText(AsyncResult.initial(true))).toBe(
      "Loading Sources…"
    );
    expect(sourcesEmptyText(AsyncResult.failure(Cause.fail("down")))).toMatch(
      /^Couldn’t load your Sources/u
    );
    expect(sourcesEmptyText(AsyncResult.success([]))).toBe("Nothing matches.");
  });
});

describe(CommandPaletteNoDeps, () => {
  it("opens a page in place, and Backspace goes back", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(CommandPaletteNoDeps, props);
          s.resolve(
            LoadRecent,
            CommandPaletteMessage.LoadedRecent({ issues: [] })
          )
            .loaded("sources", [])
            .childEmit(
              FilterMenu,
              "palette",
              FilterMenuEvents.Picked({ value: "page:grouping" })
            )
            .keydown(Locator.className("palette"), "Backspace")
            .childEmit(
              FilterMenu,
              "palette",
              FilterMenuEvents.Picked({ value: "page:grouping" })
            )
            .childEmit(
              FilterMenu,
              "palette-grouping",
              FilterMenuEvents.Picked({ value: "grouping:priority" })
            )
            .emitted(
              CommandPaletteEvents.Picked({ value: "grouping:priority" })
            );
        })
      )
    ).not.toThrow();
  });

  it("passes a command on, and opens a found Issue", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(CommandPaletteNoDeps, props);
          s.resolve(
            LoadRecent,
            CommandPaletteMessage.LoadedRecent({ issues: [] })
          )
            .loaded("sources", [])
            .childEmit(
              FilterMenu,
              "palette",
              FilterMenuEvents.Picked({ value: "help" })
            )
            .emitted(CommandPaletteEvents.Picked({ value: "help" }))
            .childEmit(
              FilterMenu,
              "palette",
              FilterMenuEvents.Filtered({ filter: "bank" })
            )
            .loaded("matches", [bank])
            .childEmit(
              FilterMenu,
              "palette",
              FilterMenuEvents.Picked({ value: `issue:${bank.id}` })
            )
            .emitted(CommandPaletteEvents.PickedIssue({ issue: bank }));
        })
      )
    ).not.toThrow();
  });

  it("opens a recently viewed Issue before anything is typed", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(CommandPaletteNoDeps, props);
          s.resolve(
            LoadRecent,
            CommandPaletteMessage.LoadedRecent({ issues: [bank] })
          )
            .loaded("sources", [])
            .childEmit(
              FilterMenu,
              "palette",
              FilterMenuEvents.Picked({ value: `issue:${bank.id}` })
            )
            .emitted(CommandPaletteEvents.PickedIssue({ issue: bank }));
        })
      )
    ).not.toThrow();
  });
});
