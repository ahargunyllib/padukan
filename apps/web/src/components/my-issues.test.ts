import type { Connection, Issue } from "@padukan/domain";
import {
  ConnectionId,
  ConnectionLabel,
  IssueId,
  SourceId,
} from "@padukan/domain";
import { DateTime, Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { focusAfterLeaving, groupIssues } from "./my-issues.ts";

const work = ConnectionId.make("00000000-0000-4000-8000-000000000001");
const side = ConnectionId.make("00000000-0000-4000-8000-000000000002");

const connection = (id: ConnectionId, label: string): Connection => ({
  id,
  provider: "linear",
  label: ConnectionLabel.make(label),
  displayName: label,
  identityName: "Sam",
  status: "active",
  lastSyncedAt: Option.none(),
});

const issue = (
  n: number,
  connectionId: ConnectionId,
  category: Issue["status"]["category"],
  position: number
): Issue => ({
  id: IssueId.make(`00000000-0000-4000-8000-00000000010${n}`),
  connectionId,
  sourceId: SourceId.make("00000000-0000-4000-8000-000000000200"),
  sourceName: "Engineering",
  key: `ENG-${n}`,
  title: `Issue ${n}`,
  url: "https://linear.app",
  status: { externalId: "s", name: "S", category, position },
  priority: Option.none(),
  dueOn: Option.none(),
  updatedAt: DateTime.makeUnsafe(0),
});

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
      [connection(work, "Work"), connection(side, "Side")]
    );

    expect(
      groups.map((group) => [
        group.label,
        group.issues.map((i) => i.key).join(" "),
      ])
    ).toStrictEqual([
      ["In Progress", "ENG-4"],
      ["Todo", "ENG-5 ENG-3 ENG-1"],
      ["Backlog", "ENG-2"],
    ]);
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
});
