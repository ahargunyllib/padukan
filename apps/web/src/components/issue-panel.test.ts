import type { Issue } from "@padukan/domain";
import { ConnectionId, IssueId, SourceId } from "@padukan/domain";
import { DateTime, Effect, Option } from "effect";
import type { Scope } from "effect";
import { Component } from "effect/ui";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { describe, expect, it } from "vite-plus/test";

import { RememberIssue } from "#domain/recent-issues";

import { IssuePanelEvents, IssuePanelNoDeps } from "./issue-panel.ts";

const issue: Issue = {
  id: IssueId.make("00000000-0000-4000-8000-000000000001"),
  connectionId: ConnectionId.make("00000000-0000-4000-8000-000000000101"),
  sourceId: SourceId.make("00000000-0000-4000-8000-000000000201"),
  sourceName: "Engineering",
  key: "ENG-1",
  title: "Issue 1",
  url: Option.some("https://linear.app"),
  status: {
    externalId: "review",
    name: "In Review",
    category: "in_progress",
    position: 1,
  },
  assignee: "nobody",
  priority: Option.none(),
  dueOn: Option.none(),
  updatedAt: DateTime.makeUnsafe(Date.UTC(2026, 11, 10)),
  unread: false,
  snooze: Option.none(),
  staleSince: Option.none(),
  changedByAgent: false,
  blockedBy: 0,
  subIssues: Option.none(),
};

const props = {
  issue,
  label: "Work",
  compose: 0,
  mod: "⌘" as const,
  planned: false,
  providerName: "Linear",
};

// The description and Comments stay loading; these steps don't need them.
const open = Effect.map(HtmlScene.make(IssuePanelNoDeps, props), (s) =>
  s.keepPending("detail").resolve(RememberIssue, Component.noop)
);

// A Scene step throws when its expectation fails, so a scene that runs
// without throwing passed.
const scene = (effect: Effect.Effect<void, never, Scope.Scope>) => () => {
  Effect.runSync(Effect.scoped(effect));
};

const button = (name: string | RegExp) => HtmlLocator.role("button", { name });

describe("IssuePanel", () => {
  it("changes the Status from its value, as s does", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* open;
          s.click(button("Status: In Review. Change Status")).emitted(
            IssuePanelEvents.Requested({ action: "status" })
          );
        })
      )
    ).not.toThrow();
  });

  it("changes the assignee from its value, as a does", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* open;
          s.click(button("Assignee: Unassigned. Change assignee")).emitted(
            IssuePanelEvents.Requested({ action: "assign" })
          );
        })
      )
    ).not.toThrow();
  });

  it("keeps only Add to Today and Open in its Provider as Actions", () => {
    const toolbar = HtmlLocator.role("toolbar", { name: "ENG-1 Actions" });

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* open;
          s.expect(Locator.inside(toolbar, button(/Add to Today/u)))
            .toExist()
            .expect(Locator.inside(toolbar, button(/Open in Linear/u)))
            .toExist()
            .expect(button(/^Change Status/u))
            .toBeAbsent()
            .expect(button(/^Change assignee/u))
            .toBeAbsent()
            .click(Locator.inside(toolbar, button(/Add to Today/u)))
            .emitted(IssuePanelEvents.Requested({ action: "plan" }));
        })
      )
    ).not.toThrow();
  });
});
