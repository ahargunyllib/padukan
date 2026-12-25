import type { Connection, Issue } from "@padukan/domain";
import {
  ConnectionId,
  ConnectionLabel,
  IssueId,
  SourceId,
} from "@padukan/domain";
import { DateTime, Option, Schema } from "effect";
import { describe, expect, it } from "vite-plus/test";

import {
  defaultDisplay,
  Display,
  filterIssues,
  filterOptions,
  extendSelection,
  focusAfterLeaving,
  groupIssues,
  groupSelection,
  keyWidthStyle,
  moveHorizontally,
  moveVertically,
  noFilters,
  reachableGroups,
  PAGE_SIZE,
  shownCount,
  sortIssues,
  toggleCollapsed,
  toggleFilter,
  toggleGroup,
  toggleSelected,
  wantsClosed,
} from "./issue-view.ts";

const work = ConnectionId.make("00000000-0000-4000-8000-000000000001");
const side = ConnectionId.make("00000000-0000-4000-8000-000000000002");
const engineering = SourceId.make("00000000-0000-4000-8000-000000000200");
const design = SourceId.make("00000000-0000-4000-8000-000000000201");

const connection = (id: ConnectionId, label: string): Connection => ({
  id,
  provider: "linear",
  label: ConnectionLabel.make(label),
  displayName: label,
  identityName: "Sam",
  status: "active",
  lastSyncedAt: Option.none(),
});

const context = {
  connections: [connection(work, "Work"), connection(side, "Side")],
};

const issue = (
  n: number,
  connectionId: ConnectionId,
  category: Issue["status"]["category"],
  position: number,
  more: Partial<Issue> = {}
): Issue => ({
  id: IssueId.make(
    `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`
  ),
  connectionId,
  sourceId: engineering,
  sourceName: "Engineering",
  key: `ENG-${n}`,
  title: `Issue ${n}`,
  url: Option.some("https://linear.app"),
  status: {
    externalId: `s${position}`,
    name: `S${position}`,
    category,
    position,
  },
  assignee: "identity",
  priority: Option.none(),
  dueOn: Option.none(),
  updatedAt: DateTime.makeUnsafe(0),
  unread: false,
  snooze: Option.none(),
  staleSince: Option.none(),
  changedByAgent: false,
  blockedBy: 0,
  subIssues: Option.none(),
  ...more,
});

const keys = (issues: readonly Issue[]) => issues.map((i) => i.key).join(" ");

describe(groupIssues, () => {
  it("groups by Status Category, then Connection, then the Provider's Status order", () => {
    const groups = groupIssues(
      [
        issue(1, side, "todo", 2),
        issue(2, work, "backlog", 1),
        issue(3, work, "todo", 3),
        issue(4, work, "in_progress", 4),
        issue(5, work, "todo", 2),
      ],
      defaultDisplay,
      context
    );

    expect(
      groups.map((group) => [group.label, keys(group.issues)])
    ).toStrictEqual([
      ["In Progress", "ENG-4"],
      ["Todo", "ENG-5 ENG-3 ENG-1"],
      ["Backlog", "ENG-2"],
    ]);
  });

  it("keeps empty Status Categories when a Board asks for them", () => {
    const groups = groupIssues(
      [issue(1, work, "todo", 1)],
      defaultDisplay,
      context,
      {
        keepEmptyCategories: true,
      }
    );

    expect(groups.map((group) => group.issues.length)).toStrictEqual([0, 1, 0]);
  });

  it("puts Statuses with one name in one group, in the Provider's order", () => {
    const groups = groupIssues(
      [
        issue(1, work, "in_progress", 5, {
          status: {
            externalId: "a",
            name: "In Review",
            category: "in_progress",
            position: 5,
          },
        }),
        issue(2, side, "in_progress", 5, {
          status: {
            externalId: "b",
            name: "In Review",
            category: "in_progress",
            position: 5,
          },
        }),
        issue(3, work, "todo", 2),
      ],
      { grouping: "status", ordering: "status" },
      context
    );

    expect(
      groups.map((group) => [group.label, keys(group.issues)])
    ).toStrictEqual([
      ["In Review", "ENG-1 ENG-2"],
      ["S2", "ENG-3"],
    ]);
  });

  it("groups by priority, most urgent first and No priority last", () => {
    const groups = groupIssues(
      [
        issue(1, work, "todo", 1),
        issue(2, work, "todo", 1, { priority: Option.some(3) }),
        issue(3, work, "todo", 1, { priority: Option.some(1) }),
      ],
      { grouping: "priority", ordering: "status" },
      context
    );

    expect(groups.map((group) => group.label)).toStrictEqual([
      "Urgent",
      "Medium",
      "No priority",
    ]);
  });

  it("groups by Source and by Connection in the order the Connections were made", () => {
    const issues = [
      issue(1, side, "todo", 1),
      issue(2, work, "todo", 1, { sourceId: design, sourceName: "Design" }),
    ];

    expect(
      groupIssues(
        issues,
        { grouping: "connection", ordering: "status" },
        context
      ).map((group) => group.label)
    ).toStrictEqual(["Work · Linear", "Side · Linear"]);

    expect(
      groupIssues(
        issues,
        { grouping: "source", ordering: "status" },
        context
      ).map((group) => group.label)
    ).toStrictEqual(["Design", "Engineering"]);
  });

  it("makes one group without grouping, and none when nothing is left", () => {
    const display = { grouping: "none", ordering: "key" } as const;

    expect(
      groupIssues([issue(1, work, "todo", 1)], display, context)
    ).toHaveLength(1);
    expect(groupIssues([], display, context)).toHaveLength(0);
  });
});

describe(sortIssues, () => {
  it("orders keys by their number, not their text", () => {
    const sorted = sortIssues(
      [issue(10, work, "todo", 1), issue(9, work, "todo", 1)],
      "key",
      context
    );

    expect(keys(sorted)).toBe("ENG-9 ENG-10");
  });

  it("puts the most recently updated first", () => {
    const sorted = sortIssues(
      [
        issue(1, work, "todo", 1, { updatedAt: DateTime.makeUnsafe(1000) }),
        issue(2, work, "todo", 1, { updatedAt: DateTime.makeUnsafe(5000) }),
      ],
      "updated",
      context
    );

    expect(keys(sorted)).toBe("ENG-2 ENG-1");
  });

  it("puts the soonest due date first and Issues without one last", () => {
    const sorted = sortIssues(
      [
        issue(1, work, "todo", 1),
        issue(2, work, "todo", 1, { dueOn: Option.some("2026-12-20") }),
        issue(3, work, "todo", 1, { dueOn: Option.some("2026-12-12") }),
      ],
      "due",
      context
    );

    expect(keys(sorted)).toBe("ENG-3 ENG-2 ENG-1");
  });
});

describe(filterIssues, () => {
  const issues = [
    issue(1, work, "todo", 1, { title: "Fix the login button" }),
    issue(2, side, "in_progress", 2),
    issue(3, work, "done", 3),
  ];

  it("leaves Done and Canceled out", () => {
    expect(keys(filterIssues(issues, noFilters))).toBe("ENG-1 ENG-2");
  });

  it("matches every word of the search in the key or the title", () => {
    expect(
      keys(filterIssues(issues, { ...noFilters, text: "login FIX" }))
    ).toBe("ENG-1");
    expect(keys(filterIssues(issues, { ...noFilters, text: "eng-2" }))).toBe(
      "ENG-2"
    );
  });

  it("keeps any value within a field and every field together", () => {
    const byConnection = toggleFilter(noFilters, "connection", work);

    expect(keys(filterIssues(issues, byConnection))).toBe("ENG-1");

    const both = toggleFilter(byConnection, "connection", side);

    expect(keys(filterIssues(issues, both))).toBe("ENG-1 ENG-2");
    expect(
      keys(filterIssues(issues, toggleFilter(both, "category", "in_progress")))
    ).toBe("ENG-2");
  });

  it("keeps only the unread Issues, or only the read ones", () => {
    const mixed = [
      issue(1, work, "todo", 1, { unread: true }),
      issue(2, side, "in_progress", 2),
    ];

    expect(
      keys(filterIssues(mixed, toggleFilter(noFilters, "read", "unread")))
    ).toBe("ENG-1");
    expect(
      keys(filterIssues(mixed, toggleFilter(noFilters, "read", "read")))
    ).toBe("ENG-2");
    expect(
      filterOptions(mixed, noFilters, context)
        .filter((option) => option.field === "read")
        .map((option) => [option.label, option.count])
    ).toStrictEqual([
      ["Unread", Option.some(1)],
      ["Read", Option.some(1)],
    ]);
  });

  it("shows Done and Canceled when a Status Category filter asks for them", () => {
    const done = toggleFilter(noFilters, "category", "done");

    expect(keys(filterIssues(issues, done))).toBe("ENG-3");
    expect(
      keys(filterIssues(issues, toggleFilter(done, "category", "todo")))
    ).toBe("ENG-1 ENG-3");
  });

  it("takes a value out when it is toggled again", () => {
    const twice = toggleFilter(
      toggleFilter(noFilters, "priority", "none"),
      "priority",
      "none"
    );

    expect(twice.values.priority).toStrictEqual([]);
  });
});

describe(filterOptions, () => {
  it("counts the open Issues per value and keeps a filtered value with none", () => {
    const options = filterOptions(
      [issue(1, work, "todo", 1), issue(2, work, "todo", 1)],
      toggleFilter(noFilters, "category", "backlog"),
      context
    );

    expect(
      options
        .filter((option) => option.field === "category")
        .map((option) => [option.label, option.count])
    ).toStrictEqual([
      ["Todo", Option.some(2)],
      ["Backlog", Option.some(0)],
      ["Done", Option.none()],
      ["Canceled", Option.none()],
    ]);
  });

  it("counts Done and Canceled once a filter has loaded them", () => {
    const options = filterOptions(
      [issue(1, work, "todo", 1), issue(2, work, "done", 4)],
      toggleFilter(noFilters, "category", "done"),
      context
    );

    expect(
      options
        .filter(
          (option) => option.field === "category" || option.field === "status"
        )
        .map((option) => [option.field, option.label, option.count])
    ).toStrictEqual([
      ["category", "Todo", Option.some(1)],
      ["category", "Done", Option.some(1)],
      ["category", "Canceled", Option.some(0)],
      ["status", "S1", Option.some(1)],
      ["status", "S4", Option.some(1)],
    ]);
  });
});

describe(wantsClosed, () => {
  it("asks for closed Issues only when Done or Canceled is filtered on", () => {
    expect(wantsClosed(noFilters)).toBeFalsy();
    expect(
      wantsClosed(toggleFilter(noFilters, "category", "todo"))
    ).toBeFalsy();
    expect(
      wantsClosed(toggleFilter(noFilters, "category", "canceled"))
    ).toBeTruthy();
  });
});

describe("moving focus", () => {
  const groups = groupIssues(
    [
      issue(1, work, "in_progress", 1),
      issue(2, work, "todo", 1),
      issue(3, work, "todo", 2),
      issue(4, work, "todo", 3),
    ],
    defaultDisplay,
    context,
    { keepEmptyCategories: true }
  );

  const [first, second, third, fourth] = groups.flatMap((g) => g.issues);

  it("runs through every group in a List", () => {
    expect(moveVertically(groups, first.id, "list", 1)?.key).toBe("ENG-2");
    expect(moveVertically(groups, fourth.id, "list", 1)?.key).toBe("ENG-4");
  });

  it("stays in the column on a Board", () => {
    expect(moveVertically(groups, first.id, "board", 1)?.key).toBe("ENG-1");
    expect(moveVertically(groups, second.id, "board", 1)?.key).toBe("ENG-3");
  });

  it("moves across columns at the same height, skipping empty ones", () => {
    expect(moveHorizontally(groups, third.id, -1)?.key).toBe("ENG-1");
    expect(moveHorizontally(groups, first.id, 1)?.key).toBe("ENG-2");
    // Backlog is empty, so there is nothing to the right of Todo.
    expect(moveHorizontally(groups, third.id, 1)?.key).toBe("ENG-3");
  });

  it("starts at the first Issue when nothing is focused", () => {
    expect(moveVertically(groups, null, "list", -1)?.key).toBe("ENG-1");
  });
});

describe(shownCount, () => {
  it("draws a page at a time and always the focused Issue", () => {
    expect(shownCount(120, 1, -1)).toBe(PAGE_SIZE);
    expect(shownCount(120, 2, -1)).toBe(PAGE_SIZE * 2);
    expect(shownCount(120, 1, 70)).toBe(71);
    expect(shownCount(10, 1, -1)).toBe(10);
  });
});

describe(keyWidthStyle, () => {
  it("fits the longest key", () => {
    expect(
      keyWidthStyle([
        issue(1, work, "todo", 1),
        issue(2, work, "todo", 1, { key: "padukan-web#142" }),
      ])
    ).toBe("--key-width: 15ch");
    expect(keyWidthStyle([])).toBe("--key-width: 0ch");
  });
});

describe(focusAfterLeaving, () => {
  const rows = [
    issue(1, work, "todo", 1),
    issue(2, work, "todo", 2),
    issue(3, work, "todo", 3),
  ];

  it("moves to the next row when the focused one leaves", () => {
    expect(focusAfterLeaving(rows, rows[1].id)).toBe(rows[2].id);
  });

  it("moves to the previous row at the end of the list", () => {
    expect(focusAfterLeaving(rows, rows[2].id)).toBe(rows[1].id);
  });

  it("has nothing to focus when the last row leaves", () => {
    expect(focusAfterLeaving([rows[0]], rows[0].id)).toBeNull();
  });

  it("skips the rows that leave with it", () => {
    const leaving = new Set([rows[0].id, rows[1].id]);

    expect(focusAfterLeaving(rows, rows[0].id, leaving)).toBe(rows[2].id);
    expect(focusAfterLeaving(rows, rows[1].id, leaving)).toBe(rows[2].id);
  });

  it("looks back when every row after it leaves", () => {
    const leaving = new Set([rows[1].id, rows[2].id]);

    expect(focusAfterLeaving(rows, rows[1].id, leaving)).toBe(rows[0].id);
  });

  it("stays when the focused Issue isn't leaving", () => {
    expect(focusAfterLeaving(rows, rows[0].id, new Set([rows[1].id]))).toBe(
      rows[0].id
    );
  });
});

describe(toggleSelected, () => {
  const [a, b] = [issue(1, work, "todo", 1).id, issue(2, work, "todo", 2).id];

  it("selects an Issue, or deselects a selected one", () => {
    expect(toggleSelected([a], b)).toStrictEqual([a, b]);
    expect(toggleSelected([a, b], a)).toStrictEqual([b]);
  });
});

describe(extendSelection, () => {
  const rows = [1, 2, 3, 4, 5].map((n) => issue(n, work, "todo", n));
  const [r1, r2, r3, r4, r5] = rows.map((row) => row.id);

  it("selects from the focused Issue when nothing is selected yet", () => {
    expect(
      extendSelection(rows, { selected: [], anchor: null }, r2, r3)
    ).toStrictEqual([r2, r3]);
  });

  it("selects from the anchor to the new focus", () => {
    expect(
      extendSelection(rows, { selected: [r2, r3], anchor: r2 }, r3, r5)
    ).toStrictEqual([r2, r3, r4, r5]);
  });

  it("deselects the rows it leaves on the way back to the anchor", () => {
    expect(
      extendSelection(rows, { selected: [r2, r3, r4], anchor: r2 }, r4, r3)
    ).toStrictEqual([r2, r3]);
  });

  it("crosses the anchor in the other direction", () => {
    expect(
      extendSelection(rows, { selected: [r3, r4], anchor: r3 }, r4, r1)
    ).toStrictEqual([r1, r2, r3]);
  });

  it("keeps Issues selected outside the range", () => {
    expect(
      extendSelection(rows, { selected: [r5, r1], anchor: r1 }, r1, r2)
    ).toStrictEqual([r5, r1, r2]);
  });
});

describe(reachableGroups, () => {
  const groups = groupIssues(
    [issue(1, work, "in_progress", 1), issue(2, work, "todo", 2)],
    defaultDisplay,
    context
  );

  it("empties a collapsed List group, so keys pass over its Issues", () => {
    const reachable = reachableGroups(groups, {
      ...defaultDisplay,
      collapsed: ["in_progress"],
    });

    expect(
      reachable.map((group) => [group.label, keys(group.issues)])
    ).toStrictEqual([
      ["In Progress", ""],
      ["Todo", "ENG-2"],
    ]);

    expect(moveVertically(reachable, null, "list", 1)?.key).toBe("ENG-2");
  });

  it("keeps every column open on a Board", () => {
    expect(
      reachableGroups(groups, {
        ...defaultDisplay,
        layout: "board",
        collapsed: ["in_progress"],
      })
    ).toStrictEqual(groups);
  });
});

describe(toggleCollapsed, () => {
  it("collapses an open group and opens a collapsed one", () => {
    expect(toggleCollapsed(["todo"], "backlog")).toStrictEqual([
      "todo",
      "backlog",
    ]);
    expect(toggleCollapsed(["todo", "backlog"], "todo")).toStrictEqual([
      "backlog",
    ]);
  });
});

describe("A saved Display", () => {
  it("reads a Display saved before groups collapsed as having none collapsed", () => {
    expect(
      Schema.decodeUnknownSync(Display)({
        layout: "list",
        grouping: "priority",
        ordering: "updated",
      })
    ).toStrictEqual({
      layout: "list",
      grouping: "priority",
      ordering: "updated",
      collapsed: [],
    });
  });
});

describe(toggleGroup, () => {
  const [a, b, c] = [1, 2, 3].map((n) => issue(n, work, "todo", n).id);

  it("selects the rest of a group, keeping what is selected elsewhere", () => {
    expect(groupSelection([c, a], [a, b])).toBe("some");
    expect(toggleGroup([c, a], [a, b])).toStrictEqual([c, a, b]);
  });

  it("deselects a group that is all selected", () => {
    expect(groupSelection([a, b, c], [a, b])).toBe("all");
    expect(toggleGroup([a, b, c], [a, b])).toStrictEqual([c]);
    expect(groupSelection([c], [a, b])).toBe("none");
  });
});
