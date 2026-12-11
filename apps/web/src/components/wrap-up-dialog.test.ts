import type { Issue } from "@padukan/domain";
import { ConnectionId, IssueId, PlanDate, SourceId } from "@padukan/domain";
import { DateTime, Effect, Option } from "effect";
import type { Scope } from "effect";
import { Command, Component } from "effect/ui";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { describe, expect, it } from "vite-plus/test";

import { AddToDayPlan } from "#api/add-to-day-plan";
import { planDateLabel } from "#domain/day-plan";

import {
  WrapUpDialogNoDeps,
  WrapUpEvents,
  wrapUpOf,
} from "./wrap-up-dialog.ts";

const today = PlanDate.make("2026-12-11");
const tomorrow = PlanDate.make("2026-12-12");

const issue = (n: number, category: Issue["status"]["category"]): Issue => ({
  id: IssueId.make(`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`),
  connectionId: ConnectionId.make("00000000-0000-4000-8000-000000000101"),
  sourceId: SourceId.make("00000000-0000-4000-8000-000000000201"),
  sourceName: "Engineering",
  key: `ENG-${n}`,
  title: `Issue ${n}`,
  url: Option.some("https://linear.app"),
  status: { externalId: category, name: category, category, position: 1 },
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

const done = issue(1, "done");
const started = issue(2, "in_progress");
const dropped = issue(3, "canceled");
const todo = issue(4, "todo");

// A Scene step throws when its expectation fails, so a scene that runs
// without throwing passed.
const scene = (effect: Effect.Effect<void, never, Scope.Scope>) => () => {
  Effect.runSync(Effect.scoped(effect));
};

const button = (name: RegExp) => HtmlLocator.role("button", { name });

/** The move a click should issue, matched by its arguments. */
const move = (issueIds: readonly IssueId[]) =>
  AddToDayPlan.make({ params: { date: tomorrow }, payload: { issueIds } }).pipe(
    Command.match({
      onSuccess: () => Component.noop,
      onFailure: () => Component.noop,
    })
  );

describe(wrapUpOf, () => {
  it("splits the plan into Done and unfinished, leaving out Canceled", () => {
    const { done: finished, unfinished } = wrapUpOf([
      done,
      started,
      dropped,
      todo,
    ]);

    expect(finished.map((one) => one.key)).toStrictEqual(["ENG-1"]);
    expect(unfinished.map((one) => one.key)).toStrictEqual(["ENG-2", "ENG-4"]);
  });
});

describe(WrapUpDialogNoDeps, () => {
  it("moves the unfinished Issues to tomorrow's Day Plan", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(WrapUpDialogNoDeps, {
            issues: [done, started, todo],
            today,
            tomorrow,
          });

          s.resolve(HtmlCommand.Focus, { found: true })
            .expect(button(/^Move 2 Issues to tomorrow$/u))
            .toExist()
            .click(button(/^Move 2 Issues to tomorrow$/u))
            .expectExact(move([started.id, todo.id]))
            .resolve(AddToDayPlan, {
              date: tomorrow,
              issueIds: [started.id, todo.id],
              issues: [started, todo],
              leftover: Option.none(),
              due: [],
            })
            .emitted(
              WrapUpEvents.Moved({
                text: `Moved 2 Issues to ${planDateLabel(tomorrow)}.`,
              })
            );
        })
      )
    ).not.toThrow();
  });

  it("offers only Close when everything is done", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(WrapUpDialogNoDeps, {
            issues: [done],
            today,
            tomorrow,
          });

          s.resolve(HtmlCommand.Focus, { found: true })
            .expect(button(/^Move/u))
            .toBeAbsent()
            .click(button(/^Close$/u))
            .emitted(WrapUpEvents.Closed());
        })
      )
    ).not.toThrow();
  });
});
