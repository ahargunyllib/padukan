import type { DayPlan, Issue } from "@padukan/domain";
import {
  ConnectionId,
  DAY_PLAN_LIMIT,
  IssueId,
  PlanDate,
  SourceId,
} from "@padukan/domain";
import { DateTime, Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import {
  carryOver,
  dueIssues,
  leftoverIssues,
  localPlanDate,
  movePlanned,
  plannedIssues,
  togglePlanned,
} from "./day-plan.ts";

const id = (n: number) =>
  IssueId.make(`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`);

const [a, b, c, d] = [id(1), id(2), id(3), id(4)];

const issue = (issueId: IssueId): Issue => ({
  id: issueId,
  connectionId: ConnectionId.make("00000000-0000-4000-8000-000000000101"),
  sourceId: SourceId.make("00000000-0000-4000-8000-000000000201"),
  sourceName: "Engineering",
  key: `ENG-${issueId.slice(-1)}`,
  title: "An Issue",
  url: Option.some("https://linear.app"),
  status: { externalId: "todo", name: "Todo", category: "todo", position: 1 },
  assignee: "identity",
  priority: Option.none(),
  dueOn: Option.none(),
  updatedAt: DateTime.makeUnsafe(Date.UTC(2026, 11, 10)),
  unread: false,
  snooze: Option.none(),
  staleSince: Option.none(),
  changedByAgent: false,
  blockedBy: 0,
  subIssues: Option.none(),
});

const today = PlanDate.make("2026-12-11");
const yesterday = PlanDate.make("2026-12-10");

describe(localPlanDate, () => {
  it("names the date in the browser's timezone, with leading zeros", () => {
    expect(localPlanDate(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});

describe(togglePlanned, () => {
  it("adds an Issue at the end of the plan", () => {
    expect(togglePlanned([a, b], [c])).toStrictEqual({
      _tag: "Changed",
      issueIds: [a, b, c],
    });
  });

  it("takes out an Issue that is already planned", () => {
    expect(togglePlanned([a, b, c], [b])).toStrictEqual({
      _tag: "Changed",
      issueIds: [a, c],
    });
  });

  it("refuses to add past the limit", () => {
    const full = Array.from({ length: DAY_PLAN_LIMIT }, (_, n) => id(n + 10));

    expect(togglePlanned(full, [a])).toStrictEqual({ _tag: "Full" });
    expect(togglePlanned(full, [id(10)])._tag).toBe("Changed");
  });

  it("adds the unplanned Issues of a selection, in its order", () => {
    expect(togglePlanned([a, b], [d, b, c])).toStrictEqual({
      _tag: "Changed",
      issueIds: [a, b, d, c],
    });
  });

  it("takes out a selection that is all planned", () => {
    expect(togglePlanned([a, b, c, d], [d, b])).toStrictEqual({
      _tag: "Changed",
      issueIds: [a, c],
    });
  });

  it("adds none of a selection that would pass the limit", () => {
    const almost = Array.from({ length: DAY_PLAN_LIMIT - 1 }, (_, n) =>
      id(n + 10)
    );

    expect(togglePlanned(almost, [a, b])).toStrictEqual({ _tag: "Full" });
    expect(togglePlanned(almost, [a])._tag).toBe("Changed");
  });

  it("changes nothing for an empty selection", () => {
    expect(togglePlanned([a], [])).toStrictEqual({ _tag: "Unchanged" });
  });
});

describe(movePlanned, () => {
  it("swaps an Issue with the one above or below it", () => {
    expect(movePlanned([a, b, c], b, -1)).toStrictEqual({
      _tag: "Changed",
      issueIds: [b, a, c],
    });
    expect(movePlanned([a, b, c], b, 1)).toStrictEqual({
      _tag: "Changed",
      issueIds: [a, c, b],
    });
  });

  it("does nothing at either end or for an Issue not in the plan", () => {
    expect(movePlanned([a, b], a, -1)).toStrictEqual({ _tag: "Unchanged" });
    expect(movePlanned([a, b], b, 1)).toStrictEqual({ _tag: "Unchanged" });
    expect(movePlanned([a, b], c, 1)).toStrictEqual({ _tag: "Unchanged" });
  });
});

describe(carryOver, () => {
  it("adds the leftover Issues at the end, skipping planned ones", () => {
    expect(carryOver([a], [b, a, c])).toStrictEqual({
      _tag: "Changed",
      issueIds: [a, b, c],
    });
  });

  it("does nothing when every leftover Issue is already planned", () => {
    expect(carryOver([a, b], [b])).toStrictEqual({ _tag: "Unchanged" });
  });

  it("adds only as many as fit", () => {
    const almost = Array.from({ length: DAY_PLAN_LIMIT - 1 }, (_, n) =>
      id(n + 10)
    );

    expect(carryOver(almost, [a, b])).toStrictEqual({
      _tag: "Changed",
      issueIds: [...almost, a],
    });
    expect(carryOver([...almost, c], [a])).toStrictEqual({ _tag: "Full" });
  });
});

describe(plannedIssues, () => {
  const plan: DayPlan = {
    date: today,
    issueIds: [c, a, d],
    issues: [issue(a), issue(c)],
    leftover: Option.some({ date: yesterday, issues: [issue(b), issue(d)] }),
    due: [issue(c), issue(id(7))],
  };

  it("lists the planned Issues in plan order, from the plan or the leftovers", () => {
    expect(plannedIssues(plan).map((i) => i.id)).toStrictEqual([c, a, d]);
  });

  it("leaves out an Issue it doesn't know yet", () => {
    expect(
      plannedIssues({ ...plan, issueIds: [b, id(9)], leftover: Option.none() })
    ).toStrictEqual([]);
  });

  it("offers only the leftovers not already planned", () => {
    expect(leftoverIssues(plan).map((i) => i.id)).toStrictEqual([b]);
  });

  it("offers only the due Issues not already planned, and shows one planned from there at once", () => {
    expect(dueIssues(plan).map((i) => i.id)).toStrictEqual([id(7)]);
    expect(
      plannedIssues({
        ...plan,
        issueIds: [id(7)],
        leftover: Option.none(),
      }).map((i) => i.id)
    ).toStrictEqual([id(7)]);
  });
});
