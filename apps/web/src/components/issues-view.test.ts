import type { DayPlan, Issue } from "@padukan/domain";
import {
  ConnectionId,
  IssueId,
  IssueNotFound,
  PlanDate,
  SourceId,
} from "@padukan/domain";
import { DateTime, Effect, Option } from "effect";
import type { Scope } from "effect";
import { Command, Component } from "effect/ui";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Menu } from "effect/ui/kit";
import { Locator } from "effect/ui/testing";
import { describe, expect, it } from "vite-plus/test";

import { SetDayPlan } from "#api/set-day-plan";
import { issueRowId } from "#components/issue-layouts";
import { defaultDisplay } from "#domain/issue-view";
import { AppRoute } from "#routes";
import type { IssuesRoute } from "#routes";

import { IssuesViewNoDeps } from "./issues-view.ts";

const today = PlanDate.make("2026-12-11");
const yesterday = PlanDate.make("2026-12-10");

const issue = (
  n: number,
  category: Issue["status"]["category"] = "todo"
): Issue => ({
  id: IssueId.make(`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`),
  connectionId: ConnectionId.make("00000000-0000-4000-8000-000000000101"),
  sourceId: SourceId.make("00000000-0000-4000-8000-000000000201"),
  sourceName: "Engineering",
  key: `ENG-${n}`,
  title: `Issue ${n}`,
  url: "https://linear.app",
  status: { externalId: category, name: category, category, position: 1 },
  assignee: "identity",
  priority: Option.none(),
  dueOn: Option.none(),
  updatedAt: DateTime.makeUnsafe(Date.UTC(2026, 11, 10)),
});

const [one, two, three, four] = [
  issue(1),
  issue(2, "done"),
  issue(3),
  issue(4),
];

const plan: DayPlan = {
  date: today,
  issueIds: [one.id, two.id, three.id],
  issues: [one, two, three],
  leftover: Option.some({ date: yesterday, issues: [four] }),
};

const props = (route: IssuesRoute) => ({
  active: true,
  mod: "⌘" as const,
  request: null,
  route,
  display: defaultDisplay,
  today,
});

const todayRoute = AppRoute.Today({ params: {}, search: {} });

/** The save a key should issue. A Scene matches it by its arguments. */
const save = (issueIds: readonly IssueId[]) =>
  SetDayPlan.make({ params: { date: today }, payload: { issueIds } }).pipe(
    Command.match({
      onSuccess: () => Component.noop,
      onFailure: () => Component.noop,
    })
  );

// A Scene step throws when its expectation fails, so a scene that runs
// without throwing passed.
const scene = (effect: Effect.Effect<void, never, Scope.Scope>) => () => {
  Effect.runSync(Effect.scoped(effect));
};

const rows = HtmlLocator.role("option");
const row = (name: RegExp) => HtmlLocator.role("option", { name });

describe("Today", () => {
  it("lists the Day Plan in order, Done Issues included", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(todayRoute));
          s.loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .expect(rows)
            .toHaveCount(3)
            .expect(Locator.text("1 of 3 done"))
            .toExist()
            .expect(Locator.text("Carry over"))
            .toExist();
        })
      )
    ).not.toThrow();
  });

  it("moves the focused Issue down with ⌥↓", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(todayRoute));
          s.loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "ArrowDown", alt: true })
            .expectExact(
              save([two.id, one.id, three.id]),
              HtmlCommand.ScrollIntoView
            )
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .resolve(SetDayPlan, {
              ...plan,
              issueIds: [two.id, one.id, three.id],
            });
        })
      )
    ).not.toThrow();
  });

  it("takes the focused Issue out with t", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(todayRoute));
          s.loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "t" })
            .expectExact(save([two.id, three.id]), HtmlCommand.ScrollIntoView)
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .resolve(SetDayPlan, { ...plan, issueIds: [two.id, three.id] });
        })
      )
    ).not.toThrow();
  });

  it("carries over the last Day Plan's unfinished Issues with ⇧T", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(todayRoute));
          s.loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "T", shift: true })
            .expectExact(
              save([one.id, two.id, three.id, four.id]),
              HtmlCommand.ScrollIntoView
            )
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .resolve(SetDayPlan, {
              ...plan,
              issueIds: [one.id, two.id, three.id, four.id],
            });
        })
      )
    ).not.toThrow();
  });
});

describe("A Day Plan the Worker refuses", () => {
  it("says so, and the plan stays as it was", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(todayRoute));
          s.loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "t" })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .fail(SetDayPlan, new IssueNotFound())
            .expect(HtmlLocator.role("alert"))
            .toHaveText(/Couldn't save today's Day Plan/u)
            .expect(rows)
            .toHaveCount(3);
        })
      )
    ).not.toThrow();
  });
});

describe("My Issues and the Day Plan", () => {
  const mine = AppRoute.MyIssues({ params: {}, search: {} });

  it("marks planned Issues and adds the focused one with t", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [four, one])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .expect(Locator.text("Today"))
            .toHaveCount(1)
            // The list orders ENG-1 before ENG-4; ENG-1 is focused first.
            .fireDocument("keydown", { key: "j" })
            .expectExact(HtmlCommand.ScrollIntoView)
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .fireDocument("keydown", { key: "t" })
            .expectExact(
              save([one.id, two.id, three.id, four.id]),
              HtmlCommand.ScrollIntoView
            )
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .resolve(SetDayPlan, {
              ...plan,
              issueIds: [one.id, two.id, three.id, four.id],
            });
        })
      )
    ).not.toThrow();
  });

  it("leaves the Today keys alone outside Today", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [one])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "ArrowDown", alt: true })
            .expectIgnored();
        })
      )
    ).not.toThrow();
  });
});

describe("An Issue's right-click menu", () => {
  const mine = AppRoute.MyIssues({ params: {}, search: {} });

  it("focuses the right-clicked Issue and adds it to Today", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [four, one])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .childEmit(Menu, "issue-menu", {
              _tag: "RequestedOpen",
              reason: "trigger-press",
              triggerId: issueRowId(four.id),
            })
            .expect(row(/ENG-4/u))
            .toHaveAttribute("aria-selected", "true")
            // The Menu's own update doesn't run in a Scene, so its popup
            // stays hidden; the item is drawn all the same.
            .expect(Locator.text("Add to Today"))
            .toExist()
            .childEmit(Menu, "issue-menu", { _tag: "Picked", value: "plan" })
            .expectExact(
              save([one.id, two.id, three.id, four.id]),
              HtmlCommand.ScrollIntoView
            )
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .resolve(SetDayPlan, {
              ...plan,
              issueIds: [one.id, two.id, three.id, four.id],
            });
        })
      )
    ).not.toThrow();
  });
});
