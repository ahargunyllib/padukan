/// <reference types="node" />
import type { DatabaseSync } from "node:sqlite";

import type { StatusCategory } from "@padukan/domain";
import { DAY_PLAN_LIMIT, IssueId, PlanDate, UserId } from "@padukan/domain";
import { DateTime, Effect, Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import * as DayPlans from "../src/modules/day-plans/store.ts";
import { makeDatabase } from "./support/sqlite-d1.ts";

const me = UserId.make("7d1c3c58-1111-4222-8333-444455556666");
const someoneElse = UserId.make("7d1c3c58-2222-4222-8333-444455556666");

const yesterday = PlanDate.make("2026-12-10");
const today = PlanDate.make("2026-12-11");

const NOW = "2026-12-11T00:00:00.000Z";

const connectionOf = (n: number) => `00000000-0000-4000-8000-00000000010${n}`;
const sourceOf = (n: number) => `00000000-0000-4000-8000-00000000020${n}`;

/** A User with one Connection and one Source, named after `n`. */
const seedUser = (sqlite: DatabaseSync, userId: UserId, n: number) => {
  sqlite
    .prepare(
      `INSERT INTO users (id, email, name, google_subject, created_at, updated_at)
       VALUES (?, ?, 'Sam', ?, ?, ?)`
    )
    .run(userId, `sam${n}@example.com`, `google-${n}`, NOW, NOW);
  sqlite
    .prepare(
      `INSERT INTO connection (id, user_id, provider, external_account_id, label,
         display_name, identity_external_id, identity_name, created_at, updated_at)
       VALUES (?, ?, 'linear', ?, 'Work', 'Work', 'me', 'Sam', ?, ?)`
    )
    .run(connectionOf(n), userId, `org-${n}`, NOW, NOW);
  sqlite
    .prepare(
      `INSERT INTO source (id, connection_id, external_id, kind, name)
       VALUES (?, ?, 'team', 'team', 'Engineering')`
    )
    .run(sourceOf(n), connectionOf(n));
};

const seedIssue = (
  sqlite: DatabaseSync,
  n: number,
  owner: number,
  category: StatusCategory
): IssueId => {
  const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

  sqlite
    .prepare(
      `INSERT INTO issue (id, connection_id, source_id, external_id, key, title, url,
         status_external_id, status_name, status_category, status_position,
         assigned_to_me, external_updated_at, synced_at)
       VALUES (?, ?, ?, ?, ?, 'An Issue', 'https://linear.app', ?, ?, ?, 1, 1, ?, ?)`
    )
    .run(
      id,
      connectionOf(owner),
      sourceOf(owner),
      `issue-${n}`,
      `ENG-${n}`,
      category,
      category,
      category,
      NOW,
      NOW
    );

  return IssueId.make(id);
};

const setup = () => {
  const database = makeDatabase();
  seedUser(database.sqlite, me, 1);
  seedUser(database.sqlite, someoneElse, 2);

  const issues = {
    finished: seedIssue(database.sqlite, 1, 1, "done"),
    open: seedIssue(database.sqlite, 2, 1, "in_progress"),
    other: seedIssue(database.sqlite, 3, 1, "todo"),
    notMine: seedIssue(database.sqlite, 4, 2, "todo"),
  };

  const run = async <A, E>(
    f: (store: DayPlans.StoreShape) => Effect.Effect<A, E>
  ) =>
    await DayPlans.make.pipe(
      Effect.flatMap(f),
      Effect.provide(database.layer),
      Effect.runPromise
    );

  return { ...database, issues, run };
};

const keysOf = (plan: { readonly issues: readonly { key: string }[] }) =>
  plan.issues.map((issue) => issue.key);

describe("Day Plan store", () => {
  it("keeps the order it was given, and an empty date is an empty plan", async () => {
    const { issues, run } = setup();

    const saved = await run((store) =>
      store.set({
        userId: me,
        date: today,
        issueIds: [issues.other, issues.finished, issues.other],
      })
    );

    expect(keysOf(saved)).toStrictEqual(["ENG-3", "ENG-1"]);

    const empty = await run((store) =>
      store.get({ userId: me, date: yesterday })
    );

    expect(empty.issueIds).toStrictEqual([]);
  });

  it("offers the last plan's unfinished Issues that aren't planned yet", async () => {
    const { issues, run } = setup();

    const plan = await run((store) =>
      Effect.gen(function* () {
        yield* store.set({
          userId: me,
          date: yesterday,
          issueIds: [issues.finished, issues.open, issues.other],
        });
        yield* store.set({ userId: me, date: today, issueIds: [issues.other] });

        return yield* store.get({ userId: me, date: today });
      })
    );

    expect(
      Option.map(plan.leftover, (leftover) => ({
        date: leftover.date,
        keys: keysOf(leftover),
      }))
    ).toStrictEqual(Option.some({ date: yesterday, keys: ["ENG-2"] }));
  });

  it("offers nothing once every unfinished Issue is carried over", async () => {
    const { issues, run } = setup();

    const plan = await run((store) =>
      Effect.gen(function* () {
        yield* store.set({
          userId: me,
          date: yesterday,
          issueIds: [issues.finished, issues.open],
        });

        return yield* store.set({
          userId: me,
          date: today,
          issueIds: [issues.open],
        });
      })
    );

    expect(plan.leftover).toStrictEqual(Option.none());
  });

  it("refuses another User's Issue and changes nothing", async () => {
    const { issues, run } = setup();

    const result = await run((store) =>
      Effect.gen(function* () {
        yield* store.set({ userId: me, date: today, issueIds: [issues.open] });

        const refused = yield* Effect.flip(
          store.set({
            userId: me,
            date: today,
            issueIds: [issues.other, issues.notMine],
          })
        );

        return {
          refused: refused._tag,
          plan: keysOf(yield* store.get({ userId: me, date: today })),
        };
      })
    );

    expect(result).toStrictEqual({
      refused: "IssueNotFound",
      plan: ["ENG-2"],
    });
  });

  it("adds Remind me's Issues after the planned ones and snoozes them until the date", async () => {
    const { issues, run, sqlite } = setup();
    const tomorrow = PlanDate.make("2099-01-01");
    const until = DateTime.makeUnsafe("2099-01-01T00:00:00.000Z");

    const plan = await run((store) =>
      Effect.gen(function* () {
        yield* store.set({
          userId: me,
          date: tomorrow,
          issueIds: [issues.open],
        });

        return yield* store.remind({
          userId: me,
          date: tomorrow,
          issueIds: [issues.other, issues.open],
          until,
        });
      })
    );

    expect(
      plan.issues.map((issue) => [
        issue.key,
        Option.isSome(issue.snooze) ? "snoozed" : "shown",
      ])
    ).toStrictEqual([
      ["ENG-2", "snoozed"],
      ["ENG-3", "snoozed"],
    ]);

    expect(
      sqlite
        .prepare(
          "SELECT key, snoozed_until FROM issue WHERE snoozed = 1 ORDER BY key"
        )
        .all()
        .map((row) => ({ ...row }))
    ).toStrictEqual([
      { key: "ENG-2", snoozed_until: "2099-01-01T00:00:00.000Z" },
      { key: "ENG-3", snoozed_until: "2099-01-01T00:00:00.000Z" },
    ]);
  });

  it("refuses Remind me past a full Day Plan, and snoozes nothing", async () => {
    const { issues, run, sqlite } = setup();

    const full = Array.from({ length: DAY_PLAN_LIMIT }, (_, n) =>
      seedIssue(sqlite, 100 + n, 1, "todo")
    );

    const refused = await run((store) =>
      Effect.gen(function* () {
        yield* store.set({ userId: me, date: today, issueIds: full });

        return yield* Effect.flip(
          store.remind({
            userId: me,
            date: today,
            issueIds: [issues.other],
            until: DateTime.makeUnsafe("2099-01-01T00:00:00.000Z"),
          })
        );
      })
    );

    expect(refused._tag).toBe("DayPlanFull");
    expect({
      ...sqlite
        .prepare("SELECT COUNT(*) AS n FROM issue WHERE snoozed = 1")
        .get(),
    }).toStrictEqual({ n: 0 });
  });

  it("drops an Issue from every plan when its Connection is disconnected", async () => {
    const { issues, run, sqlite } = setup();

    await run((store) =>
      store.set({ userId: me, date: today, issueIds: [issues.open] })
    );
    sqlite.prepare("DELETE FROM connection WHERE id = ?").run(connectionOf(1));

    const plan = await run((store) => store.get({ userId: me, date: today }));

    expect(plan.issueIds).toStrictEqual([]);
  });

  it("offers the open Issues assigned to the Identity that are due by the date and aren't planned", async () => {
    const { issues, run, sqlite } = setup();

    const due = (id: IssueId, day: string) =>
      sqlite.prepare("UPDATE issue SET due_on = ? WHERE id = ?").run(day, id);

    // ENG-1 is done, ENG-4 another User's, ENG-5 someone else's, ENG-6 due
    // later, ENG-7 snoozed and ENG-2 planned.
    const theirs = seedIssue(sqlite, 5, 1, "todo");
    const later = seedIssue(sqlite, 6, 1, "todo");
    const snoozed = seedIssue(sqlite, 7, 1, "todo");

    sqlite
      .prepare("UPDATE issue SET assigned_to_me = 0 WHERE id = ?")
      .run(theirs);
    sqlite
      .prepare(
        "UPDATE issue SET snoozed = 1, snoozed_until = '2099-01-01T00:00:00.000Z' WHERE id = ?"
      )
      .run(snoozed);

    for (const id of [issues.finished, issues.notMine, theirs, snoozed]) {
      due(id, "2026-12-01");
    }

    due(issues.open, "2026-12-01");
    due(issues.other, "2026-12-11");
    due(later, "2026-12-12");

    const before = await run((store) => store.get({ userId: me, date: today }));

    expect(before.due.map((issue) => issue.key)).toStrictEqual([
      "ENG-2",
      "ENG-3",
    ]);

    const planned = await run((store) =>
      store.set({ userId: me, date: today, issueIds: [issues.open] })
    );

    expect(planned.due.map((issue) => issue.key)).toStrictEqual(["ENG-3"]);
    expect(Option.getOrNull(planned.due[0]?.dueOn ?? Option.none())).toBe(
      "2026-12-11"
    );
  });

  it("adds Issues after the planned ones, keeps a planned one where it is, and refuses what doesn't fit", async () => {
    const { issues, run, sqlite } = setup();

    await run((store) =>
      store.set({ userId: me, date: today, issueIds: [issues.open] })
    );

    const added = await run((store) =>
      store.add({
        userId: me,
        date: today,
        issueIds: [issues.other, issues.open],
      })
    );

    expect(added.issueIds).toStrictEqual([issues.open, issues.other]);

    const filler = Array.from({ length: DAY_PLAN_LIMIT - 2 }, (_, n) =>
      seedIssue(sqlite, 200 + n, 1, "todo")
    );

    await run((store) =>
      store.add({ userId: me, date: today, issueIds: filler })
    );

    const refused = await run((store) =>
      Effect.flip(
        store.add({ userId: me, date: today, issueIds: [issues.finished] })
      )
    );

    expect(refused._tag).toBe("DayPlanFull");
  });
});
