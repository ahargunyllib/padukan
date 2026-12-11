import type { DayPlan, Issue, IssueId } from "@padukan/domain";
import { DAY_PLAN_LIMIT, PlanDate } from "@padukan/domain";
import { Option, Schema } from "effect";

const makePlanDate = Schema.decodeSync(PlanDate);

const twoDigits = (value: number) => String(value).padStart(2, "0");

/** The calendar date of `now` in the browser's timezone, as a Day Plan names it. */
export const localPlanDate = (now: Date): PlanDate =>
  makePlanDate(
    `${now.getFullYear()}-${twoDigits(now.getMonth() + 1)}-${twoDigits(now.getDate())}`
  );

/** A date as people read it, such as "Thursday, December 10". */
export const planDateLabel = (date: PlanDate): string => {
  const day = new Date(`${date}T00:00:00`);

  return Number.isNaN(day.getTime())
    ? date
    : day.toLocaleDateString(undefined, {
        weekday: "long",
        month: "long",
        day: "numeric",
      });
};

/**
 * The plan with `change` made to every Issue it holds: planned, left over
 * and due. Optimistic updates use it, so Today changes with the other Views.
 */
export const mapPlanIssues = (
  plan: DayPlan,
  change: (issue: Issue) => Issue
): DayPlan => ({
  ...plan,
  issues: plan.issues.map(change),
  leftover: Option.map(plan.leftover, (leftover) => ({
    ...leftover,
    issues: leftover.issues.map(change),
  })),
  due: plan.due.map(change),
});

/**
 * The planned Issues in plan order. An Issue not loaded yet is left out; one
 * just planned from the leftovers or the due Issues shows at once.
 */
export const plannedIssues = (plan: DayPlan): readonly Issue[] => {
  const known = new Map(
    [
      ...plan.due,
      ...plan.issues,
      ...Option.match(plan.leftover, {
        onNone: () => [],
        onSome: (leftover) => leftover.issues,
      }),
    ].map((issue) => [issue.id, issue])
  );

  return plan.issueIds.flatMap((id) => {
    const issue = known.get(id);

    return issue === undefined ? [] : [issue];
  });
};

/** The leftover Issues not already in the plan. */
export const leftoverIssues = (plan: DayPlan): readonly Issue[] =>
  Option.match(plan.leftover, {
    onNone: () => [],
    onSome: (leftover) =>
      leftover.issues.filter((issue) => !plan.issueIds.includes(issue.id)),
  });

/**
 * The Issues due on or before the plan's date that it doesn't hold, soonest
 * first. Today offers them under Due.
 */
export const dueIssues = (plan: DayPlan): readonly Issue[] =>
  plan.due.filter((issue) => !plan.issueIds.includes(issue.id));

/** What a change to a plan's order asks for, or why it can't be made. */
export type PlanChange =
  | { readonly _tag: "Changed"; readonly issueIds: readonly IssueId[] }
  | { readonly _tag: "Unchanged" }
  | { readonly _tag: "Full" };

const changed = (issueIds: readonly IssueId[]): PlanChange => ({
  _tag: "Changed",
  issueIds,
});

const unchanged: PlanChange = { _tag: "Unchanged" };

/**
 * `t` on one Issue or a selection: takes them all out when every one is
 * planned, else adds the rest at the end, in the order given. Adding past
 * the limit adds none.
 */
export const togglePlanned = (
  issueIds: readonly IssueId[],
  ids: readonly IssueId[]
): PlanChange => {
  const adding = [...new Set(ids)].filter((id) => !issueIds.includes(id));

  if (ids.length === 0) {
    return unchanged;
  }

  if (adding.length === 0) {
    return changed(issueIds.filter((planned) => !ids.includes(planned)));
  }

  return issueIds.length + adding.length > DAY_PLAN_LIMIT
    ? { _tag: "Full" }
    : changed([...issueIds, ...adding]);
};

/** `⌥↑` / `⌥↓` (`step` -1 or 1): swaps the Issue with its neighbor. */
export const movePlanned = (
  issueIds: readonly IssueId[],
  id: IssueId,
  step: 1 | -1
): PlanChange => {
  const from = issueIds.indexOf(id);
  const to = from + step;

  if (from === -1 || to < 0 || to >= issueIds.length) {
    return unchanged;
  }

  const moved = [...issueIds];
  moved[from] = issueIds[to] ?? id;
  moved[to] = id;

  return changed(moved);
};

/**
 * `⇧T`: adds the leftover Issues to the end of the plan, in their old
 * order, as many as fit. `⇧D` adds the due Issues the same way.
 */
export const carryOver = (
  issueIds: readonly IssueId[],
  leftover: readonly IssueId[]
): PlanChange => {
  const adding = leftover
    .filter((id) => !issueIds.includes(id))
    .slice(0, DAY_PLAN_LIMIT - issueIds.length);

  if (adding.length === 0) {
    return leftover.some((id) => !issueIds.includes(id))
      ? { _tag: "Full" }
      : unchanged;
  }

  return changed([...issueIds, ...adding]);
};
