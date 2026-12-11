import { Unauthorized } from "@padukan/api";
import type { Connection, DayPlan, Issue, Status } from "@padukan/domain";
import {
  ConnectionId,
  ConnectionLabel,
  DayPlanFull,
  IssueId,
  IssueNotFound,
  PlanDate,
  ProviderForbidden,
  ProviderNotFound,
  SourceId,
} from "@padukan/domain";
import { DateTime, Effect, Option } from "effect";
import type { Scope } from "effect";
import { Command, Component, Router } from "effect/ui";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Menu } from "effect/ui/kit";
import { Locator } from "effect/ui/testing";
import { describe, expect, it } from "vite-plus/test";

import { MarkRead } from "#api/mark-read";
import { RefreshIssue } from "#api/refresh-issue";
import { SetAssignee } from "#api/set-assignee";
import { SetDayPlan } from "#api/set-day-plan";
import { SetStatus } from "#api/set-status";
import { RemindMe, SnoozeIssues } from "#api/snooze";
import { issueRowId } from "#components/issue-layouts";
import { StatusMenu } from "#components/status-menu";
import { CopyOnKey, RestoreFocus } from "#domain/browser";
import { defaultDisplay } from "#domain/issue-view";
import { startOfDate } from "#domain/snooze";
import { FilterMenu } from "#kit/filter-menu";
import { AppRoute } from "#routes";
import type { IssuesRoute } from "#routes";

import { IssuesViewEvents, IssuesViewNoDeps } from "./issues-view.ts";
import { SaveViewDialog, SaveViewEvents } from "./save-view-dialog.ts";
import { WrapUpDialog, WrapUpEvents } from "./wrap-up-dialog.ts";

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
  due: [],
};

const props = (route: IssuesRoute) => ({
  active: true,
  mod: "⌘" as const,
  request: null,
  reveal: null,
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

/** The assignee change a pick should issue, matched by its arguments. */
const assign = (id: IssueId, assignee: "identity" | "nobody") =>
  SetAssignee.make({ params: { id }, payload: { assignee } }).pipe(
    Command.match({
      onSuccess: () => Component.noop,
      onFailure: () => Component.noop,
    })
  );

/** The read-state change `u` should issue, matched by its arguments. */
const markRead = (issueIds: readonly IssueId[], unread: boolean) =>
  MarkRead.make({ payload: { issueIds, unread } }).pipe(
    Command.match({
      onSuccess: () => Component.noop,
      onFailure: () => Component.noop,
    })
  );

/** The Snooze a pick or `b` should issue, matched by its arguments. */
const snooze = (
  issueIds: readonly IssueId[],
  until: Option.Option<PlanDate> | null
) =>
  SnoozeIssues.make({
    payload: {
      issueIds,
      snooze:
        until === null
          ? Option.none()
          : Option.some({ until: Option.map(until, startOfDate) }),
    },
  }).pipe(
    Command.match({
      onSuccess: () => Component.noop,
      onFailure: () => Component.noop,
    })
  );

/** The Remind me a pick should issue, matched by its arguments. */
const remind = (date: PlanDate, issueIds: readonly IssueId[]) =>
  RemindMe.make({
    params: { date },
    payload: { issueIds, until: startOfDate(date) },
  }).pipe(
    Command.match({
      onSuccess: () => Component.noop,
      onFailure: () => Component.noop,
    })
  );

/** The Status change a pick should issue. */
const setStatus = (target: Issue, status: Status) =>
  SetStatus.make({
    params: { id: target.id },
    payload: { status },
  }).pipe(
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
const groupTitle = (name: RegExp) => HtmlLocator.role("button", { name });

const checkbox = (name: RegExp) =>
  Locator.inside(row(name), Locator.className("issue-check"));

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
              HtmlCommand.Focus,
              HtmlCommand.ScrollIntoView
            )
            .resolve(HtmlCommand.Focus, { found: true })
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
            .expectExact(
              save([two.id, three.id]),
              HtmlCommand.Focus,
              HtmlCommand.ScrollIntoView
            )
            .resolve(HtmlCommand.Focus, { found: true })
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
              HtmlCommand.Focus,
              HtmlCommand.ScrollIntoView
            )
            .resolve(HtmlCommand.Focus, { found: true })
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

describe("Today's Due group", () => {
  const five = issue(5);
  const six = issue(6);
  const withDue: DayPlan = { ...plan, due: [five, six] };

  it("lists the due Issues under Due, where t plans one", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(todayRoute));
          s.loaded("plan", withDue)
            .loaded("connections", [])
            .loaded("sources", [])
            .expect(HtmlLocator.role("heading", { name: /^Due/u }))
            .toExist()
            .click(Locator.text("Issue 6"))
            .fireDocument("keydown", { key: "t" })
            .expectExact(
              save([one.id, two.id, three.id, six.id]),
              HtmlCommand.Focus,
              HtmlCommand.ScrollIntoView
            )
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .resolve(SetDayPlan, {
              ...withDue,
              issueIds: [one.id, two.id, three.id, six.id],
              issues: [one, two, three, six],
              due: [five],
            });
        })
      )
    ).not.toThrow();
  });

  it("plans every due Issue with ⇧D", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(todayRoute));
          s.loaded("plan", withDue)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "D", shift: true })
            .expectExact(
              save([one.id, two.id, three.id, five.id, six.id]),
              HtmlCommand.Focus,
              HtmlCommand.ScrollIntoView
            )
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .resolve(SetDayPlan, {
              ...withDue,
              issueIds: [one.id, two.id, three.id, five.id, six.id],
              issues: [one, two, three, five, six],
              due: [],
            });
        })
      )
    ).not.toThrow();
  });
});

describe("Wrapping up the day", () => {
  it("opens the review with ⇧W, and says where the Issues went", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(todayRoute));
          s.loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "W", shift: true })
            .emitted(IssuesViewEvents.ChangedMenu({ open: true }))
            .childEmit(
              WrapUpDialog,
              "wrap-up",
              WrapUpEvents.Moved({ text: "Moved 1 Issue to Saturday." })
            )
            .emitted(IssuesViewEvents.ChangedMenu({ open: false }))
            .resolve(RestoreFocus, Component.noop)
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .expect(Locator.text("Moved 1 Issue to Saturday."))
            .toExist();
        })
      )
    ).not.toThrow();
  });
});

describe("A stale Issue", () => {
  it("shows Stale on its row", () => {
    const mine = AppRoute.MyIssues({ params: {}, search: {} });

    const stale = {
      ...one,
      staleSince: Option.some(DateTime.makeUnsafe(Date.UTC(2026, 10, 20))),
    };

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [stale, three])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .expect(row(/ENG-1/u))
            .toHaveText(/Stale: Same Status since/u);
        })
      )
    ).not.toThrow();
  });
});

describe("An Issue an agent changed", () => {
  it("names the agent's mark on its unread row", () => {
    const mine = AppRoute.MyIssues({ params: {}, search: {} });

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [
            { ...one, unread: true, changedByAgent: true },
            { ...three, unread: true },
          ])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .expect(row(/ENG-1/u))
            .toHaveAttribute("data-agent", "")
            .expect(row(/ENG-1/u))
            .toHaveText(/Unread, changed by an agent: Issue 1/u)
            .expect(row(/ENG-3/u))
            .toHaveText(/Unread: Issue 3/u);
        })
      )
    ).not.toThrow();
  });
});

describe("Blocked and sub-issue badges", () => {
  it("shows Blocked and the sub-issue progress on a row", () => {
    const mine = AppRoute.MyIssues({ params: {}, search: {} });

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [
            {
              ...one,
              blockedBy: 2,
              subIssues: Option.some({ closed: 1, total: 3 }),
            },
            three,
          ])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .expect(row(/ENG-1/u))
            .toHaveText(/Blocked by 2 open Issues/u)
            .expect(row(/ENG-1/u))
            .toHaveText(/1 of 3 sub-issues closed/u)
            .expect(Locator.text("1/3"))
            .toHaveCount(1);
        })
      )
    ).not.toThrow();
  });
});

describe("Saving a View", () => {
  it("opens the dialog from a filtered View, and says where it went", () => {
    const urgent = AppRoute.MyIssues({
      params: {},
      search: { priority: ["urgent"] },
    });

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(urgent));
          s.loaded("issues", [one])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .click(HtmlLocator.role("button", { name: "Save View" }))
            .emitted(IssuesViewEvents.ChangedMenu({ open: true }))
            .childEmit(
              SaveViewDialog,
              "save-view",
              SaveViewEvents.Saved({ name: "Urgent" })
            )
            .emitted(IssuesViewEvents.ChangedMenu({ open: false }))
            .resolve(RestoreFocus, Component.noop)
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .expect(Locator.text("Saved the View Urgent. It’s in the sidebar."))
            .toExist();
        })
      )
    ).not.toThrow();
  });

  it("asks for a Filter before saving an unfiltered View", () => {
    const mine = AppRoute.MyIssues({ params: {}, search: {} });

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [one])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .expect(HtmlLocator.role("button", { name: "Save View" }))
            .toHaveCount(0);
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
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .fail(SetDayPlan, new IssueNotFound())
            .expect(HtmlLocator.role("alert"))
            .toHaveText(/Couldn’t save today’s Day Plan/u)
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
            .expectExact(HtmlCommand.Focus, HtmlCommand.ScrollIntoView)
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .fireDocument("keydown", { key: "t" })
            .expectExact(
              save([one.id, two.id, three.id, four.id]),
              HtmlCommand.Focus,
              HtmlCommand.ScrollIntoView
            )
            .resolve(HtmlCommand.Focus, { found: true })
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
            .toHaveAttribute("data-focused", "true")
            // The Menu's own update doesn't run in a Scene, so its popup
            // stays hidden; the item is drawn all the same.
            .expect(Locator.text("Add to Today"))
            .toExist()
            .childEmit(Menu, "issue-menu", { _tag: "Picked", value: "plan" })
            .expectExact(
              save([one.id, two.id, three.id, four.id]),
              HtmlCommand.Focus,
              HtmlCommand.ScrollIntoView
            )
            .resolve(HtmlCommand.Focus, { found: true })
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

describe("A selection", () => {
  const mine = AppRoute.MyIssues({ params: {}, search: {} });

  const done: Status = {
    externalId: "done",
    name: "Done",
    category: "done",
    position: 2,
  };

  it("grows with x and ⇧J, and t takes it all out of Today", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [one, three, four])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "x" })
            .expect(row(/ENG-1/u))
            .toHaveAttribute("aria-selected", "true")
            .fireDocument("keydown", { key: "J", shift: true })
            .expectExact(HtmlCommand.Focus, HtmlCommand.ScrollIntoView)
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .expect(row(/ENG-3/u))
            .toHaveAttribute("aria-selected", "true")
            .expect(row(/ENG-4/u))
            .toHaveAttribute("aria-selected", "false")
            .expect(Locator.text("2 selected"))
            .toExist()
            // ENG-1 and ENG-3 are both planned, so t takes both out.
            .fireDocument("keydown", { key: "t" })
            .expectExact(
              save([two.id]),
              HtmlCommand.Focus,
              HtmlCommand.ScrollIntoView
            )
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .resolve(SetDayPlan, { ...plan, issueIds: [two.id] })
            .fireDocument("keydown", { key: "Escape" })
            .expect(Locator.text("2 selected"))
            .toHaveCount(0);
        })
      )
    ).not.toThrow();
  });

  it("grows and shrinks with a row's checkbox, which opens nothing", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [one, three, four])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .expect(Locator.attr("data-selecting", "true"))
            .toHaveCount(0)
            .click(checkbox(/ENG-1/u))
            .expect(row(/ENG-1/u))
            .toHaveAttribute("aria-selected", "true")
            .click(checkbox(/ENG-3/u))
            .expect(Locator.text("2 selected"))
            .toExist()
            .expect(Locator.attr("data-selecting", "true"))
            .toExist()
            .expect(Locator.attr("aria-label", /details$/u))
            .toHaveCount(0)
            .click(checkbox(/ENG-1/u))
            .expect(row(/ENG-1/u))
            .toHaveAttribute("aria-selected", "false")
            .expect(Locator.text("1 selected"))
            .toExist();
        })
      )
    ).not.toThrow();
  });

  it("takes in a whole group with its checkbox, and lets it all go", () => {
    const groupCheckbox = Locator.inside(
      HtmlLocator.role("heading"),
      Locator.className("issue-check")
    );

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [one, three, four])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .click(checkbox(/ENG-3/u))
            .expect(groupCheckbox)
            .toHaveAttribute("data-checked", "some")
            .click(groupCheckbox)
            .expect(Locator.text("3 selected"))
            .toExist()
            .expect(groupCheckbox)
            .toHaveAttribute("data-checked", "all")
            .click(groupCheckbox)
            .expect(
              rows.pipe(Locator.and(Locator.attr("aria-selected", "true")))
            )
            .toHaveCount(0)
            .expect(groupCheckbox)
            .toHaveAttribute("data-checked", "none");
        })
      )
    ).not.toThrow();
  });

  it("takes in the focused Issue's group with ⇧X, and lets it go", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [one, three, four])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "X", shift: true })
            .expect(Locator.text("3 selected"))
            .toExist()
            .fireDocument("keydown", { key: "X", shift: true })
            .expect(
              rows.pipe(Locator.and(Locator.attr("aria-selected", "true")))
            )
            .toHaveCount(0);
        })
      )
    ).not.toThrow();
  });

  it("moves every selected Issue with s, and says which ones failed", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [one, three])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "x" })
            .fireDocument("keydown", { key: "J", shift: true })
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .fireDocument("keydown", { key: "s" })
            .emitted(IssuesViewEvents.ChangedMenu({ open: true }))
            .childEmit(StatusMenu, `status-${one.id},${three.id}`, {
              _tag: "Picked",
              moves: [
                { issueId: one.id, status: done },
                { issueId: three.id, status: done },
              ],
            })
            .emitted(IssuesViewEvents.ChangedMenu({ open: false }))
            .expectExact(
              setStatus(one, done),
              setStatus(three, done),
              HtmlCommand.Focus,
              HtmlCommand.ScrollIntoView,
              RestoreFocus
            )
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .resolve(RestoreFocus, Component.noop)
            .resolve(setStatus(one, done), { ...one, status: done })
            .fail(setStatus(three, done), new IssueNotFound())
            // Focus goes to the Issue that failed, back in the list.
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .expect(row(/ENG-3/u))
            .toHaveAttribute("data-focused", "true")
            .expect(HtmlLocator.role("alert"))
            .toHaveText(
              /^Moved ENG-1 to Done. Couldn.t move ENG-3 to Done. It is back in todo./u
            )
            .expect(Locator.text("Retry"))
            .toExist();
        })
      )
    ).not.toThrow();
  });
});

describe("Changing the assignee", () => {
  const mine = AppRoute.MyIssues({ params: {}, search: {} });

  const source = AppRoute.Source({
    params: { id: SourceId.make("00000000-0000-4000-8000-000000000201") },
    search: {},
  });

  const theirs: Issue = { ...issue(5), assignee: "someone" };

  it("unassigns the focused Issue with a, and it leaves My Issues", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [one, four])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "a" })
            .emitted(IssuesViewEvents.ChangedMenu({ open: true }))
            .childEmit(FilterMenu, `assignee-${one.id}`, {
              _tag: "Picked",
              value: "nobody",
            })
            .emitted(IssuesViewEvents.ChangedMenu({ open: false }))
            .expectExact(
              assign(one.id, "nobody"),
              HtmlCommand.Focus,
              HtmlCommand.ScrollIntoView,
              RestoreFocus
            )
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .resolve(RestoreFocus, Component.noop)
            // Focus moves on to the next Issue, as the row leaves.
            .expect(row(/ENG-4/u))
            .toHaveAttribute("data-focused", "true")
            .resolve(SetAssignee, { ...one, assignee: "nobody" })
            .expect(HtmlLocator.role("status"))
            .toHaveText("Unassigned ENG-1.")
            .expect(Locator.className("toast-action"))
            .toHaveText(/Undo/u);
        })
      )
    ).not.toThrow();
  });

  it("can't undo taking someone else's Issue, since Padukan doesn't know who they are", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(source));
          s.loaded("issues", [theirs])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "a" })
            .emitted(IssuesViewEvents.ChangedMenu({ open: true }))
            .childEmit(FilterMenu, `assignee-${theirs.id}`, {
              _tag: "Picked",
              value: "identity",
            })
            .emitted(IssuesViewEvents.ChangedMenu({ open: false }))
            .expectExact(
              assign(theirs.id, "identity"),
              HtmlCommand.Focus,
              HtmlCommand.ScrollIntoView,
              RestoreFocus
            )
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .resolve(RestoreFocus, Component.noop)
            .resolve(SetAssignee, { ...theirs, assignee: "identity" })
            .expect(HtmlLocator.role("status"))
            .toHaveText("Assigned ENG-5 to you.")
            .expect(Locator.className("toast-action"))
            .toBeAbsent()
            .fireDocument("keydown", { key: "z" })
            .expectIgnored();
        })
      )
    ).not.toThrow();
  });

  it("says so when the Provider refuses, and offers Retry", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(source));
          s.loaded("issues", [theirs])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "a" })
            .emitted(IssuesViewEvents.ChangedMenu({ open: true }))
            .childEmit(FilterMenu, `assignee-${theirs.id}`, {
              _tag: "Picked",
              value: "identity",
            })
            .emitted(IssuesViewEvents.ChangedMenu({ open: false }))
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .resolve(RestoreFocus, Component.noop)
            .fail(SetAssignee, new ProviderForbidden())
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .expect(HtmlLocator.role("alert"))
            .toHaveText(/^Couldn’t assign ENG-5 to you\./u)
            .expect(Locator.className("toast-action"))
            .toHaveText(/Retry/u)
            .fireDocument("keydown", { key: "z" })
            .expectExact(assign(theirs.id, "identity"))
            .resolve(SetAssignee, { ...theirs, assignee: "identity" });
        })
      )
    ).not.toThrow();
  });

  it("assigns every selected Issue to you with a", () => {
    const mineUnassigned = AppRoute.Unassigned({ params: {}, search: {} });
    const five: Issue = { ...issue(5), assignee: "nobody" };
    const six: Issue = { ...issue(6), assignee: "nobody" };

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(
            IssuesViewNoDeps,
            props(mineUnassigned)
          );

          s.loaded("issues", [five, six])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "x" })
            .fireDocument("keydown", { key: "J", shift: true })
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .fireDocument("keydown", { key: "a" })
            .emitted(IssuesViewEvents.ChangedMenu({ open: true }))
            .childEmit(FilterMenu, `assignee-${five.id},${six.id}`, {
              _tag: "Picked",
              value: "identity",
            })
            .emitted(IssuesViewEvents.ChangedMenu({ open: false }))
            .expectExact(
              assign(five.id, "identity"),
              assign(six.id, "identity"),
              HtmlCommand.Focus,
              HtmlCommand.ScrollIntoView,
              RestoreFocus
            )
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .resolve(RestoreFocus, Component.noop)
            .resolve(assign(five.id, "identity"), {
              ...five,
              assignee: "identity",
            })
            .resolve(assign(six.id, "identity"), {
              ...six,
              assignee: "identity",
            })
            .expect(Locator.text("Assigned 2 Issues to you."))
            .toExist();
        })
      )
    ).not.toThrow();
  });
});

describe("Copying a link and refreshing", () => {
  const mine = AppRoute.MyIssues({ params: {}, search: {} });

  it("copies the focused Issue's link with ⌘C", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [one, four])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "c", meta: true })
            .expectDefaultPrevented()
            .resolve(CopyOnKey, "text")
            .expect(HtmlLocator.role("status"))
            .toHaveText("Copied the link to ENG-1.");
        })
      )
    ).not.toThrow();
  });

  it("leaves selected text to ⌘C, as the browser would copy it", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [one, four])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "c", meta: true })
            .resolve(CopyOnKey, "selection")
            .expect(Locator.className("toast"))
            .toBeAbsent()
            .expect(HtmlLocator.role("status"))
            .toHaveText("");
        })
      )
    ).not.toThrow();
  });

  it("refreshes the focused Issue from its Provider with r", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [one, four])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "r" })
            .resolve(RefreshIssue, one)
            .expect(HtmlLocator.role("status"))
            .toHaveText("Refreshed ENG-1.");
        })
      )
    ).not.toThrow();
  });

  it("says so when the Issue is gone from its Provider", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [one, four])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "r" })
            .fail(RefreshIssue, new ProviderNotFound())
            .expect(HtmlLocator.role("alert"))
            .toHaveText(
              "ENG-1 is gone from its Provider, or you can no longer see it."
            );
        })
      )
    ).not.toThrow();
  });
});

describe("Unread Issues", () => {
  const mine = AppRoute.MyIssues({ params: {}, search: {} });
  const unread = { ...one, unread: true };
  const alsoUnread = { ...three, unread: true };

  it("marks the focused Issue read with u, and a read one unread", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [unread, four])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .expect(row(/ENG-1/u))
            .toHaveAttribute("data-unread", "")
            .expect(row(/ENG-1/u))
            .toHaveText(/Unread: Issue 1/u)
            .fireDocument("keydown", { key: "u" })
            .expectExact(markRead([unread.id], false))
            .resolve(MarkRead, undefined)
            .fireDocument("keydown", { key: "j" })
            .expectExact(HtmlCommand.Focus, HtmlCommand.ScrollIntoView)
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .fireDocument("keydown", { key: "u" })
            .expectExact(markRead([four.id], true))
            .resolve(MarkRead, undefined);
        })
      )
    ).not.toThrow();
  });

  it("marks the whole selection read when any of it is unread", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [one, alsoUnread, four])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "x" })
            .fireDocument("keydown", { key: "J", shift: true })
            .expectExact(HtmlCommand.Focus, HtmlCommand.ScrollIntoView)
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .fireDocument("keydown", { key: "u" })
            .expectExact(markRead([one.id, alsoUnread.id], false))
            .resolve(MarkRead, undefined);
        })
      )
    ).not.toThrow();
  });

  it("offers it in the right-click menu, and says so when it fails", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [unread, four])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .childEmit(Menu, "issue-menu", {
              _tag: "RequestedOpen",
              reason: "trigger-press",
              triggerId: issueRowId(unread.id),
            })
            .expect(Locator.text("Mark read"))
            .toExist()
            .childEmit(Menu, "issue-menu", { _tag: "Picked", value: "read" })
            .fail(MarkRead, new Unauthorized())
            .expect(HtmlLocator.role("alert"))
            .toHaveText(/Couldn't mark the Issues read or unread/u);
        })
      )
    ).not.toThrow();
  });
});

describe("Snooze", () => {
  const mine = AppRoute.MyIssues({ params: {}, search: {} });
  const snoozedRoute = AppRoute.Snoozed({ params: {}, search: {} });
  const tomorrow = PlanDate.make("2026-12-12");
  const typed = PlanDate.make("2026-12-20");

  it("snoozes the focused Issue until it changes, and focus moves on", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [one, three])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "b" })
            .emitted(IssuesViewEvents.ChangedMenu({ open: true }))
            .childEmit(FilterMenu, `snooze-${one.id}`, {
              _tag: "Picked",
              value: "change",
            })
            .emitted(IssuesViewEvents.ChangedMenu({ open: false }))
            .expectExact(
              snooze([one.id], Option.none()),
              HtmlCommand.Focus,
              HtmlCommand.ScrollIntoView,
              RestoreFocus
            )
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .resolve(RestoreFocus, Component.noop)
            .resolve(SnoozeIssues, undefined)
            .expect(HtmlLocator.role("status"))
            .toHaveText(/Snoozed ENG-1 until it changes/u);
        })
      )
    ).not.toThrow();
  });

  it("snoozes until a typed date", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [one, three])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "b" })
            .emitted(IssuesViewEvents.ChangedMenu({ open: true }))
            .childEmit(FilterMenu, `snooze-${one.id}`, {
              _tag: "Filtered",
              filter: "dec 20",
            })
            .childEmit(FilterMenu, `snooze-${one.id}`, {
              _tag: "Picked",
              value: typed,
            })
            .emitted(IssuesViewEvents.ChangedMenu({ open: false }))
            .expectExact(
              snooze([one.id], Option.some(typed)),
              HtmlCommand.Focus,
              HtmlCommand.ScrollIntoView,
              RestoreFocus
            )
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .resolve(RestoreFocus, Component.noop)
            .resolve(SnoozeIssues, undefined)
            .expect(HtmlLocator.role("status"))
            .toHaveText(/Snoozed ENG-1 until Sun, Dec 20/u);
        })
      )
    ).not.toThrow();
  });

  it("brings an Issue back with b in Snoozed, and shows when it comes back", () => {
    const snoozedOne = {
      ...one,
      snooze: Option.some({ until: Option.none() }),
    };

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(
            IssuesViewNoDeps,
            props(snoozedRoute)
          );

          s.loaded("issues", [snoozedOne])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .expect(row(/ENG-1/u))
            .toHaveText(/Until it changes/u)
            .fireDocument("keydown", { key: "b" })
            .expectExact(snooze([one.id], null), HtmlCommand.ScrollIntoView)
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .resolve(SnoozeIssues, undefined)
            .expect(HtmlLocator.role("status"))
            .toHaveText(/Brought back ENG-1/u);
        })
      )
    ).not.toThrow();
  });

  it("plans an Issue for a later date with Remind me, and says when the plan is full", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [one, three])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "B", shift: true })
            .emitted(IssuesViewEvents.ChangedMenu({ open: true }))
            .childEmit(FilterMenu, `remind-${one.id}`, {
              _tag: "Picked",
              value: tomorrow,
            })
            .emitted(IssuesViewEvents.ChangedMenu({ open: false }))
            .expectExact(
              remind(tomorrow, [one.id]),
              HtmlCommand.Focus,
              HtmlCommand.ScrollIntoView,
              RestoreFocus
            )
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .resolve(RestoreFocus, Component.noop)
            .fail(RemindMe, new DayPlanFull({ limit: 50 }))
            .expect(HtmlLocator.role("alert"))
            .toHaveText(/A Day Plan holds at most 50 Issues/u);
        })
      )
    ).not.toThrow();
  });

  it("offers Snooze and Remind me in the right-click menu", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [one, three])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .childEmit(Menu, "issue-menu", {
              _tag: "RequestedOpen",
              reason: "trigger-press",
              triggerId: issueRowId(one.id),
            })
            .expect(Locator.text("Snooze…"))
            .toExist()
            .expect(Locator.text("Remind me…"))
            .toExist()
            .childEmit(Menu, "issue-menu", { _tag: "Picked", value: "snooze" })
            .emitted(IssuesViewEvents.ChangedMenu({ open: true }))
            .childEmit(FilterMenu, `snooze-${one.id}`, {
              _tag: "Picked",
              value: tomorrow,
            })
            .emitted(IssuesViewEvents.ChangedMenu({ open: false }))
            .expectExact(
              snooze([one.id], Option.some(tomorrow)),
              HtmlCommand.Focus,
              HtmlCommand.ScrollIntoView,
              RestoreFocus
            )
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .resolve(RestoreFocus, Component.noop)
            .resolve(SnoozeIssues, undefined);
        })
      )
    ).not.toThrow();
  });
});

describe("Needs reply", () => {
  const needsReply = AppRoute.NeedsReply({ params: {}, search: {} });

  const connection: Connection = {
    id: ConnectionId.make("00000000-0000-4000-8000-000000000101"),
    provider: "linear",
    label: ConnectionLabel.make("Work"),
    displayName: "Work",
    identityName: "Sam",
    status: "active",
    lastSyncedAt: Option.none(),
  };

  it("keeps the Worker's order, newest Comment first, as one List", () => {
    const inProgress: Issue = {
      ...three,
      status: {
        externalId: "in_progress",
        name: "In Progress",
        category: "in_progress",
        position: 3,
      },
    };

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(needsReply));

          // Grouped by Status Category, as other Views are by default,
          // ENG-1 (Todo) would come before ENG-3 (In Progress).
          s.loaded("issues", [inProgress, one])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .expect(rows)
            .toHaveCount(2)
            .fireDocument("keydown", { key: "j" })
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .fireDocument("keydown", { key: "j" })
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .expect(row(/ENG-1/u))
            .toHaveAttribute("data-focused", "true");
        })
      )
    ).not.toThrow();
  });

  it("says what shows there when nothing does", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(needsReply));

          s.loaded("issues", [])
            .loaded("plan", plan)
            .loaded("connections", [connection])
            .loaded("sources", [])
            .expect(Locator.text("Nobody is waiting on you"))
            .toExist();
        })
      )
    ).not.toThrow();
  });
});

describe("A Native Issue", () => {
  const native: Issue = { ...issue(5), key: "P-1", url: Option.none() };

  it("has no page outside Padukan, so o says so instead of opening a tab", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(todayRoute));
          s.loaded("plan", {
            date: today,
            issueIds: [native.id],
            issues: [native],
            leftover: Option.none(),
            due: [],
          })
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "o" })
            .expect(
              Locator.text(
                "P-1 lives only in Padukan, so there’s no other page to open."
              )
            )
            .toExist();
        })
      )
    ).not.toThrow();
  });

  it("has no link to copy, so ⌘C says so", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(todayRoute));
          s.loaded("plan", {
            date: today,
            issueIds: [native.id],
            issues: [native],
            leftover: Option.none(),
            due: [],
          })
            .loaded("connections", [])
            .loaded("sources", [])
            .fireDocument("keydown", { key: "c", meta: true })
            .resolve(CopyOnKey, "nothing")
            .expect(
              Locator.text(
                "P-1 lives only in Padukan, so there’s no link to copy."
              )
            )
            .toExist();
        })
      )
    ).not.toThrow();
  });
});

describe("Collapsing a group", () => {
  const mine = AppRoute.MyIssues({ params: {}, search: {} });
  const started = issue(5, "in_progress");
  const later = issue(6, "backlog");
  const issues = [started, one, three, later];

  it("collapses the focused Issue's group with -, and focus moves on", () => {
    const collapsed = { ...defaultDisplay, collapsed: ["in_progress"] };

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", issues)
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .expect(row(/ENG-5/u))
            .toHaveAttribute("data-focused", "true")
            .fireDocument("keydown", { key: "-" })
            .expectExact(HtmlCommand.Focus, HtmlCommand.ScrollIntoView)
            .emitted(IssuesViewEvents.ChangedDisplay({ display: collapsed }))
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .props((current) => ({ ...current, display: collapsed }))
            .expect(rows)
            .toHaveCount(3)
            .expect(row(/ENG-1/u))
            .toHaveAttribute("data-focused", "true")
            .expect(groupTitle(/In Progress/u))
            .toHaveAttribute("aria-expanded", "false");
        })
      )
    ).not.toThrow();
  });

  it("passes over a collapsed group with j, and opens it on a click", () => {
    const display = { ...defaultDisplay, collapsed: ["todo"] };

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, {
            ...props(mine),
            display,
          });

          s.loaded("issues", issues)
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .expect(groupTitle(/Todo/u))
            .toHaveText(/2/u)
            .fireDocument("keydown", { key: "j" })
            .expectExact(HtmlCommand.Focus, HtmlCommand.ScrollIntoView)
            .resolve(HtmlCommand.Focus, { found: true })
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .expect(row(/ENG-6/u))
            .toHaveAttribute("data-focused", "true")
            .click(groupTitle(/Todo/u))
            .emitted(
              IssuesViewEvents.ChangedDisplay({
                display: { ...display, collapsed: [] },
              })
            );
        })
      )
    ).not.toThrow();
  });
});

describe("An Issue picked in the palette's search", () => {
  const mine = AppRoute.MyIssues({ params: {}, search: {} });
  // The panel is a child component, which a Scene doesn't draw; its
  // layout says whether it is open.
  const panelOpen = Locator.attr("data-panel", "open");

  it("opens in the View that holds it, focused with its details", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [one, three, four])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .props((current) => ({
              ...current,
              reveal: { issueId: four.id, sourceId: four.sourceId, seq: 1 },
            }))
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .expect(row(/ENG-4/u))
            .toHaveAttribute("data-focused", "true")
            .expect(panelOpen)
            .toExist();
        })
      )
    ).not.toThrow();
  });

  it("opens the collapsed group that hides it", () => {
    const collapsed = { ...defaultDisplay, collapsed: ["todo"] };

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, {
            ...props(mine),
            display: collapsed,
          });

          s.loaded("issues", [one, three, four])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .props((current) => ({
              ...current,
              reveal: { issueId: four.id, sourceId: four.sourceId, seq: 1 },
            }))
            .emitted(
              IssuesViewEvents.ChangedDisplay({
                display: { ...collapsed, collapsed: [] },
              })
            )
            .props((current) => ({
              ...current,
              display: { ...collapsed, collapsed: [] },
            }))
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .expect(row(/ENG-4/u))
            .toHaveAttribute("data-focused", "true");
        })
      )
    ).not.toThrow();
  });

  it("opens from a Source View's link once its Issues load", () => {
    const source = AppRoute.Source({
      params: { id: four.sourceId },
      search: { issue: four.id },
    });

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(source));
          // The View takes the param out of the URL, so it opens only once.
          s.resolve(Router.PatchSearch, "navigated")
            .loaded("issues", [one, three, four])
            .loaded("plan", plan)
            .loaded("connections", [])
            .loaded("sources", [])
            .resolve(HtmlCommand.ScrollIntoView, { found: true })
            .expect(row(/ENG-4/u))
            .toHaveAttribute("data-focused", "true")
            .expect(panelOpen)
            .toExist();
        })
      )
    ).not.toThrow();
  });
});

describe("An empty View", () => {
  const mine = AppRoute.MyIssues({ params: {}, search: {} });

  it("waits for the Connections and Sources before it says what to do", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, props(mine));
          s.loaded("issues", [])
            .loaded("plan", plan)
            .loaded("connections", [])
            .expect(Locator.text("Add a Connection"))
            .toBeAbsent()
            .expect(Locator.attr("aria-busy", "true"))
            .toExist()
            .loaded("sources", [])
            .expect(Locator.text("Add a Connection"))
            .toExist();
        })
      )
    ).not.toThrow();
  });

  it("holds a Board's shape while its Issues load", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(IssuesViewNoDeps, {
            ...props(mine),
            display: { ...defaultDisplay, layout: "board" as const },
          });

          s.expect(Locator.className("board-column"))
            .toHaveCount(4)
            .expect(Locator.className("issue-row"))
            .toHaveCount(0)
            .keepPending("issues")
            .keepPending("connections")
            .keepPending("sources")
            .keepPending("plan");
        })
      )
    ).not.toThrow();
  });
});
