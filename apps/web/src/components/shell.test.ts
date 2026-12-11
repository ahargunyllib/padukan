import type { Issue } from "@padukan/domain";
import {
  ConnectionId,
  IssueId,
  PlanDate,
  SourceId,
  User,
} from "@padukan/domain";
import { DateTime, Effect, Option, Schema } from "effect";
import type { Scope } from "effect";
import { Component } from "effect/ui";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { describe, expect, it } from "vite-plus/test";

import { OpenInNewTab, RestoreFocus, SkipLink } from "#domain/browser";
import { defaultDisplay } from "#domain/issue-view";
import { AppRoute } from "#routes";

import { CommandPalette, CommandPaletteEvents } from "./command-palette.ts";
import { IssuesView, IssuesViewEvents } from "./issues-view.ts";
import { paletteItems, RevealCurrentView, Shell } from "./shell.ts";

const props = {
  route: AppRoute.MyIssues({ params: {}, search: {} }),
  user: Schema.decodeUnknownSync(User)({
    id: "0b0f6b4e-7c39-4c1e-9d8b-2f6f0f3c9a11",
    email: "someone@example.com",
    name: "Someone",
    createdAt: "2026-12-11T00:00:00.000Z",
    updatedAt: "2026-12-11T00:00:00.000Z",
  }),
  mod: "⌘" as const,
  display: defaultDisplay,
  today: PlanDate.make("2026-12-11"),
};

// A Scene step throws when its expectation fails, so a scene that runs
// without throwing passed.
const scene = (effect: Effect.Effect<void, never, Scope.Scope>) => () => {
  Effect.runSync(Effect.scoped(effect));
};

const help = HtmlLocator.role("dialog", { name: "Keyboard shortcuts" });

// The skip link handles its own click, and the Views strip keeps its
// current link in sight, for as long as the Shell shows.
const shell = Effect.map(HtmlScene.make(Shell, props), (s) =>
  s.expectMount(SkipLink()).expectMount(RevealCurrentView())
);

describe(Shell, () => {
  it("opens help from the palette and closes it with Escape", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* shell;
          s.fireDocument("keydown", { key: "k", meta: true })
            .expectDefaultPrevented()
            .childEmit(
              CommandPalette,
              "palette",
              CommandPaletteEvents.Picked({ value: "help" })
            )
            // Help focuses itself as it opens; a Scene settles that by hand.
            .resolve(HtmlCommand.Focus, { found: true })
            .expect(help)
            .toExist()
            .fireDocument("keydown", { key: "Escape" })
            .expect(help)
            .toBeAbsent()
            // Closing hands focus back to where it was.
            .resolve(RestoreFocus, Component.noop);
        })
      )
    ).not.toThrow();
  });

  it("opens the palette with Ctrl K from inside a field", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* shell;
          s.fireDocument("keydown", { key: "k", ctrl: true, editable: true })
            .expectDefaultPrevented()
            .childEmit(CommandPalette, "palette", CommandPaletteEvents.Closed())
            .resolve(RestoreFocus, Component.noop);
        })
      )
    ).not.toThrow();
  });

  it("opens a Done Issue found in the palette in its Provider", () => {
    const done: Issue = {
      id: IssueId.make("00000000-0000-4000-8000-000000000012"),
      connectionId: ConnectionId.make("00000000-0000-4000-8000-000000000101"),
      sourceId: SourceId.make("00000000-0000-4000-8000-000000000201"),
      sourceName: "Engineering",
      key: "ENG-12",
      title: "Call the bank",
      url: Option.some("https://linear.app/x/issue/ENG-12"),
      status: {
        externalId: "done",
        name: "Done",
        category: "done",
        position: 3,
      },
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
    };

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* shell;
          s.fireDocument("keydown", { key: "k", meta: true })
            .childEmit(
              CommandPalette,
              "palette",
              CommandPaletteEvents.PickedIssue({ issue: done })
            )
            .expectHas(
              OpenInNewTab.make({ url: "https://linear.app/x/issue/ENG-12" })
            )
            .resolve(OpenInNewTab, Component.noop)
            .resolve(RestoreFocus, Component.noop);
        })
      )
    ).not.toThrow();
  });

  it("makes the sidebar inert while a View's menu is open", () => {
    const sidebar = Locator.className("sidebar");

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* shell;
          s.childEmit(
            IssuesView,
            "MyIssues",
            IssuesViewEvents.ChangedMenu({ open: true })
          )
            .expect(sidebar)
            .toHaveAttribute("inert", "")
            .childEmit(
              IssuesView,
              "MyIssues",
              IssuesViewEvents.ChangedMenu({ open: false })
            )
            .expect(sidebar)
            .toHaveAttribute("inert", false);
        })
      )
    ).not.toThrow();
  });

  it("ignores single-key shortcuts typed into a field", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* shell;
          s.fireDocument("keydown", {
            key: "?",
            editable: true,
          }).expectIgnored();
        })
      )
    ).not.toThrow();
  });
});

type PaletteRoute = Parameters<typeof paletteItems>[1];

/** The palette's groups on `route`, in order. */
const groupsOn = (route: PaletteRoute) => [
  ...new Set(paletteItems("⌘", route).map((item) => item.group)),
];

const valuesOn = (route: PaletteRoute) =>
  paletteItems("⌘", route).map((item) => item.value);

describe(paletteItems, () => {
  it("offers Actions on an Issue and display picks only in an Issues View", () => {
    expect(groupsOn(props.route)).toStrictEqual([
      "Focused Issue",
      "View",
      "Go to",
      "General",
    ]);
    expect(
      groupsOn(AppRoute.Connections({ params: {}, search: {} }))
    ).toStrictEqual(["Go to", "General"]);
  });

  it("offers the Day Plan's own Actions in Today, which doesn't filter", () => {
    const today = AppRoute.Today({ params: {}, search: {} });

    expect(valuesOn(today)).toContain("carryOver");
    expect(valuesOn(today)).toContain("page:sources");
    expect(valuesOn(today)).not.toContain("filter");
    expect(valuesOn(props.route)).not.toContain("carryOver");
  });
});
