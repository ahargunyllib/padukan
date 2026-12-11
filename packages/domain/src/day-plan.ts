import { RegExp, Schema } from "effect";

import { Issue, IssueId } from "./issue";

/**
 * The calendar date of a Day Plan, as `YYYY-MM-DD` in the User's timezone.
 * The browser decides which date is today.
 */
export const PlanDate = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(
      new RegExp.RegExp("^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])$")
    )
  ),
  Schema.brand("PlanDate")
);

export type PlanDate = typeof PlanDate.Type;

/** The most Issues one Day Plan holds. Kept under D1's 100 bound parameters. */
export const DAY_PLAN_LIMIT = 50;

/** A Day Plan already holds the most Issues it can. */
export class DayPlanFull extends Schema.TaggedError<DayPlanFull>()(
  "DayPlanFull",
  { limit: Schema.Int },
  { httpApiStatus: 409 }
) {
  override get message(): string {
    return `A Day Plan holds at most ${this.limit} Issues.`;
  }
}

/** The Issues of one Day Plan, in order. Each Issue appears once. */
export const PlanIssueIds = Schema.Array(IssueId).pipe(
  Schema.check(Schema.isMaxLength(DAY_PLAN_LIMIT))
);

/** The unfinished Issues of the last Day Plan before this one. */
export const Leftover = Schema.Struct({
  date: PlanDate,
  issues: Schema.Array(Issue),
});

export type Leftover = typeof Leftover.Type;

/** The most due Issues a Day Plan offers. */
export const DUE_LIMIT = 50;

/**
 * The Issues a User commits to for one date, in order. Padukan's own data,
 * never written back to a Provider. Each Issue shows its live Status, so
 * Done comes from the Provider. `issueIds` is the order, and `issues` holds
 * each planned Issue. `due` offers the open Issues assigned to the Identity
 * that are due on or before the date and aren't planned, soonest first.
 */
export const DayPlan = Schema.Struct({
  date: PlanDate,
  issueIds: Schema.Array(IssueId),
  issues: Schema.Array(Issue),
  leftover: Schema.OptionFromNullOr(Leftover),
  due: Schema.Array(Issue),
});

export type DayPlan = typeof DayPlan.Type;
