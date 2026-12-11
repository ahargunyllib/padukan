import type { Status } from "@padukan/domain";
import { IssueId } from "@padukan/domain";
import { describe, expect, it } from "vite-plus/test";

import { sharedStatuses } from "./status.ts";

const id = (n: number) =>
  IssueId.make(`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`);

const status = (
  externalId: string,
  name: string,
  category: Status["category"]
): Status => ({ externalId, name, category, position: 1 });

const linear = [
  status("l-todo", "Todo", "todo"),
  status("l-doing", "In Progress", "in_progress"),
  status("l-done", "Done", "done"),
];

const github = [
  status("open", "Open", "todo"),
  status("closed", "Closed", "done"),
];

describe(sharedStatuses, () => {
  it("offers every Status of a single Issue", () => {
    expect(
      sharedStatuses([{ issueId: id(1), statuses: linear }]).map((s) => s.name)
    ).toStrictEqual(["Todo", "In Progress", "Done"]);
  });

  it("moves each Issue to its own Provider's Status of the same name", () => {
    const other = [
      status("x-done", "done", "done"),
      status("x-todo", "Todo", "todo"),
    ];

    expect(
      sharedStatuses([
        { issueId: id(1), statuses: linear },
        { issueId: id(2), statuses: other },
      ])
    ).toStrictEqual([
      {
        key: "todo:todo",
        name: "Todo",
        category: "todo",
        moves: [
          { issueId: id(1), status: linear[0] },
          { issueId: id(2), status: other[1] },
        ],
      },
      {
        key: "done:done",
        name: "Done",
        category: "done",
        moves: [
          { issueId: id(1), status: linear[2] },
          { issueId: id(2), status: other[0] },
        ],
      },
    ]);
  });

  it("shares nothing between Providers with no Status in common", () => {
    expect(
      sharedStatuses([
        { issueId: id(1), statuses: linear },
        { issueId: id(2), statuses: github },
      ])
    ).toStrictEqual([]);
  });

  it("doesn't match a name in another Status Category", () => {
    expect(
      sharedStatuses([
        { issueId: id(1), statuses: [status("a", "Review", "in_progress")] },
        { issueId: id(2), statuses: [status("b", "Review", "done")] },
      ])
    ).toStrictEqual([]);
  });

  it("shares nothing when nothing is selected", () => {
    expect(sharedStatuses([])).toStrictEqual([]);
  });
});
