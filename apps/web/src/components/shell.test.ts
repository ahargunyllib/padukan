import { PlanDate, User } from "@padukan/domain";
import { Effect, Schema } from "effect";
import type { Scope } from "effect";
import { Component } from "effect/ui";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { describe, expect, it } from "vite-plus/test";

import { RestoreFocus } from "#domain/browser";
import { defaultDisplay } from "#domain/issue-view";
import { FilterMenu, FilterMenuEvents } from "#kit/filter-menu";
import { AppRoute } from "#routes";

import { RevealCurrentView, Shell } from "./shell.ts";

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

// The Views strip keeps its current link in sight for as long as it shows.
const shell = Effect.map(HtmlScene.make(Shell, props), (s) =>
  s.expectMount(RevealCurrentView())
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
              FilterMenu,
              "palette",
              FilterMenuEvents.Picked({ value: "help" })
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
            .childEmit(FilterMenu, "palette", FilterMenuEvents.Closed())
            .resolve(RestoreFocus, Component.noop);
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
