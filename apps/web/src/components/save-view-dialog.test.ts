import { SavedViewId, SavedViewName } from "@padukan/domain";
import { Effect, Option } from "effect";
import type { Scope } from "effect";
import { Command, Component } from "effect/ui";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { describe, expect, it } from "vite-plus/test";

import { SaveView } from "#api/saved-views";

import { SaveViewDialogNoDeps, SaveViewEvents } from "./save-view-dialog.ts";
import type { ViewToSave } from "./save-view-dialog.ts";

const view: typeof ViewToSave.Type = {
  base: "mine",
  sourceId: Option.none(),
  filters: {
    read: [],
    category: [],
    status: [],
    priority: ["urgent"],
    connection: [],
    source: [],
  },
  search: "",
};

/** The save the dialog should issue, matched by its arguments. */
const save = (name: SavedViewName) =>
  SaveView.make({ payload: { ...view, name } }).pipe(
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

const nameField = HtmlLocator.role("textbox", { name: "Name" });

describe(SaveViewDialogNoDeps, () => {
  it("saves the View under the typed name", () => {
    const name = SavedViewName.make("Urgent");

    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(SaveViewDialogNoDeps, {
            view,
            suggested: "My Issues",
          });

          s.resolve(HtmlCommand.Focus, { found: true })
            .type(nameField, "Urgent")
            .click(HtmlLocator.role("button", { name: "Save" }))
            .expectExact(save(name))
            .resolve(SaveView, {
              ...view,
              id: SavedViewId.make("00000000-0000-4000-8000-000000000301"),
              name,
            })
            .emitted(SaveViewEvents.Saved({ name: "Urgent" }));
        })
      )
    ).not.toThrow();
  });

  it("asks for a name instead of saving an empty one", () => {
    expect(
      scene(
        Effect.gen(function* () {
          const s = yield* HtmlScene.make(SaveViewDialogNoDeps, {
            view,
            suggested: "My Issues",
          });

          s.resolve(HtmlCommand.Focus, { found: true })
            .type(nameField, "  ")
            .click(HtmlLocator.role("button", { name: "Save" }))
            .resolve(HtmlCommand.Focus, { found: true })
            .expect(Locator.text("Name it in 1 to 40 characters."))
            .toExist();
        })
      )
    ).not.toThrow();
  });
});
