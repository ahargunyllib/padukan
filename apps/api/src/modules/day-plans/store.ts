import { D1Client } from "@effect/sql-d1";
import type { DayPlan, IssueId, PlanDate, UserId } from "@padukan/domain";
import {
  DAY_PLAN_LIMIT,
  DUE_LIMIT,
  DayPlanFull,
  IssueNotFound,
  PlanDate as PlanDateSchema,
} from "@padukan/domain";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";

import {
  ISSUE_COLUMNS,
  IssueRow,
  OPEN,
  persistenceDefect,
  SNOOZED,
  toIssue,
} from "../issues/store.ts";

export interface StoreShape {
  /**
   * The Day Plan of one date, in order, with the unfinished Issues of the
   * last Day Plan before it that aren't in this one, and the Issues due by
   * then that it doesn't hold. A date with no plan is an empty plan.
   */
  readonly get: (input: {
    readonly userId: UserId;
    readonly date: PlanDate;
  }) => Effect.Effect<DayPlan>;
  /**
   * Replaces the Day Plan of one date with these Issues, in this order. A
   * repeated Issue keeps its first place. Fails with IssueNotFound, and
   * changes nothing, if an Issue isn't in one of the User's Connections.
   */
  readonly set: (input: {
    readonly userId: UserId;
    readonly date: PlanDate;
    readonly issueIds: readonly IssueId[];
  }) => Effect.Effect<DayPlan, IssueNotFound>;
  /**
   * Adds the Issues to the end of the date's Day Plan, where one already in
   * it stays. Fails with DayPlanFull, and changes nothing, when they don't
   * fit.
   */
  readonly add: (input: {
    readonly userId: UserId;
    readonly date: PlanDate;
    readonly issueIds: readonly IssueId[];
  }) => Effect.Effect<DayPlan, IssueNotFound | DayPlanFull>;
  /**
   * Remind me (ADR 0013): adds the Issues to the end of the date's Day Plan,
   * where one already in it stays, and snoozes them until `until`. Fails
   * with DayPlanFull, and changes nothing, when they don't fit.
   */
  readonly remind: (input: {
    readonly userId: UserId;
    readonly date: PlanDate;
    readonly issueIds: readonly IssueId[];
    readonly until: DateTime.Utc;
  }) => Effect.Effect<DayPlan, IssueNotFound | DayPlanFull>;
}

export class Store extends Context.Service<Store, StoreShape>()(
  "@api/day-plans/store"
) {}

const LastDateRow = Schema.Struct({
  date: Schema.NullOr(PlanDateSchema),
});

export const make = Effect.gen(function* () {
  const d1 = yield* D1Client.D1Client;
  const decodeRows = Schema.decodeUnknownEffect(Schema.Array(IssueRow));
  const decodeLastDate = Schema.decodeUnknownEffect(Schema.Array(LastDateRow));

  /** The Issues planned for one date, in order. `extra` narrows them. */
  const planned = (userId: UserId, date: PlanDate, extra = d1`1 = 1`) =>
    d1`SELECT ${d1.literal(ISSUE_COLUMNS)}
        FROM day_plan_entry e
        JOIN issue i ON i.id = e.issue_id
        JOIN source s ON s.id = i.source_id
        WHERE e.user_id = ${userId} AND e.plan_date = ${date} AND ${extra}
        ORDER BY e.position`.pipe(
      Effect.flatMap(decodeRows),
      Effect.flatMap((rows) => Effect.forEach(rows, toIssue))
    );

  const get: StoreShape["get"] = ({ userId, date }) =>
    Effect.gen(function* () {
      const issues = yield* planned(userId, date);

      const [last] = yield* d1`SELECT MAX(plan_date) AS date
          FROM day_plan_entry
          WHERE user_id = ${userId} AND plan_date < ${date}`.pipe(
        Effect.flatMap(decodeLastDate)
      );

      const lastDate = Option.fromNullishOr(last?.date);

      const leftover = Option.isNone(lastDate)
        ? []
        : yield* planned(
            userId,
            lastDate.value,
            d1`i.removed = 0 AND ${d1.literal(OPEN)}
              AND e.issue_id NOT IN (SELECT issue_id FROM day_plan_entry
                WHERE user_id = ${userId} AND plan_date = ${date})`
          );

      // Due by the plan's date: open, assigned to the Identity, not
      // snoozed and not planned for it. Overdue ones come first.
      const due = yield* d1`SELECT ${d1.literal(ISSUE_COLUMNS)}
          FROM issue i
          JOIN connection c ON c.id = i.connection_id
          JOIN source s ON s.id = i.source_id
          WHERE c.user_id = ${userId} AND i.removed = 0
            AND ${d1.literal(OPEN)} AND i.assigned_to_me = 1
            AND i.due_on IS NOT NULL AND i.due_on <= ${date}
            AND NOT ${d1.literal(SNOOZED)}
            AND i.id NOT IN (SELECT issue_id FROM day_plan_entry
              WHERE user_id = ${userId} AND plan_date = ${date})
          ORDER BY i.due_on, i.status_position, i.key
          LIMIT ${DUE_LIMIT}`.pipe(
        Effect.flatMap(decodeRows),
        Effect.flatMap((rows) => Effect.forEach(rows, toIssue))
      );

      return {
        date,
        issueIds: issues.map((issue) => issue.id),
        issues,
        leftover: Option.filter(
          Option.map(lastDate, (from) => ({ date: from, issues: leftover })),
          () => leftover.length > 0
        ),
        due,
      };
    }).pipe(
      Effect.catchTags({
        SqlError: persistenceDefect("dayPlans.store.get"),
        SchemaError: persistenceDefect("dayPlans.store.get"),
      })
    );

  const set: StoreShape["set"] = ({ userId, date, issueIds }) =>
    Effect.gen(function* () {
      const ids = [...new Set(issueIds)];

      if (ids.length > 0) {
        const owned = yield* d1<{ id: string }>`SELECT i.id FROM issue i
              JOIN connection c ON c.id = i.connection_id
              WHERE c.user_id = ${userId} AND i.id IN ${d1.in(ids)}`;

        if (owned.length !== ids.length) {
          return yield* new IssueNotFound();
        }
      }

      // One row per statement keeps each under D1's bound parameter limit.
      yield* d1.batch([
        d1`DELETE FROM day_plan_entry
              WHERE user_id = ${userId} AND plan_date = ${date}`,
        ...ids.map(
          (issueId, position) =>
            d1`INSERT INTO day_plan_entry ${d1.insert({
              userId,
              planDate: date,
              issueId,
              position,
            })}`
        ),
      ]);

      return yield* get({ userId, date });
    }).pipe(
      Effect.catchTag("SqlError", persistenceDefect("dayPlans.store.set"))
    );

  const add: StoreShape["add"] = ({ userId, date, issueIds }) =>
    Effect.gen(function* () {
      const plan = yield* get({ userId, date });
      const ids = [...new Set([...plan.issueIds, ...issueIds])];

      if (ids.length > DAY_PLAN_LIMIT) {
        return yield* new DayPlanFull({ limit: DAY_PLAN_LIMIT });
      }

      return ids.length === plan.issueIds.length
        ? plan
        : yield* set({ userId, date, issueIds: ids });
    });

  return Store.of({
    get,
    set,
    add,
    remind: ({ userId, date, issueIds, until }) =>
      Effect.gen(function* () {
        // `add` checks every Issue is the User's before this snoozes them.
        yield* add({ userId, date, issueIds });

        yield* d1`UPDATE issue SET snoozed = 1,
              snoozed_until = ${DateTime.formatIso(until)}
            WHERE id IN ${d1.in(issueIds)}`;

        return yield* get({ userId, date });
      }).pipe(
        Effect.catchTag("SqlError", persistenceDefect("dayPlans.store.remind"))
      ),
  });
});

export const layer = Layer.effect(Store, make);
