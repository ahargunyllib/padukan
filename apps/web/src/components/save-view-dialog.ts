import { SaveViewPayload } from "@padukan/api";
import { SavedViewName } from "@padukan/domain";
import { Option, Predicate, Schema, Struct } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand, HtmlKeyboard } from "effect/ui/html";

import { SaveView } from "#api/saved-views";

const decodeName = Schema.decodeUnknownOption(SavedViewName);

/** What a Saved View keeps but its name, which the dialog asks for. */
export const ViewToSave = SaveViewPayload.mapFields(Struct.omit(["name"]));

export const SaveViewMessage = UiSchema.TaggedEnum({
  UpdatedName: { value: Schema.String },
  PressedSave: {},
  PressedCancel: {},
  Saved: {},
  Failed: { full: Schema.Boolean },
  MovedFocus: {},
});

export const SaveViewEvents = UiSchema.TaggedEnum({
  Closed: {},
  Saved: { name: Schema.String },
});

const Message = SaveViewMessage;

const NameInput = Html.ref("SaveViewName", "input");

const NAME_ERROR_ID = "save-view-name-error";

const formKeys = HtmlKeyboard.shortcuts([
  { key: "Escape", message: Message.PressedCancel(), whileTyping: true },
]);

/**
 * Saves the View's Filter and search under a name, which the sidebar and
 * the palette then list. It opens on the name field.
 */
export const SaveViewDialogNoDeps = Html.component({
  name: "SaveViewDialog",
  props: Schema.Struct({ view: ViewToSave, suggested: Schema.String }),
  model: Schema.Struct({
    name: Schema.String,
    saving: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  message: SaveViewMessage,
  events: SaveViewEvents,
}).make({
  init: ($) =>
    $.set({ name: $.props.suggested, saving: false, error: null }).run(
      HtmlCommand.focus(NameInput, () => Message.MovedFocus())
    ),
  update: {
    UpdatedName: ($, { value }) => $.evolve({ name: value, error: null }),
    PressedSave: ($) => {
      if ($.model.saving) {
        return $.model;
      }

      return Option.match(decodeName($.model.name), {
        onNone: () =>
          $.evolve({ error: "Name it in 1 to 40 characters." }).run(
            HtmlCommand.focus(NameInput, () => Message.MovedFocus())
          ),
        onSome: (name) =>
          $.evolve({ saving: true, error: null }).run(
            SaveView.make({ payload: { ...$.props.view, name } }).pipe(
              Command.match({
                onSuccess: () => Message.Saved(),
                onFailure: (error) =>
                  Message.Failed({
                    full: Predicate.isTagged(error, "SavedViewsFull"),
                  }),
              })
            )
          ),
      });
    },
    PressedCancel: ($) => $.emit(SaveViewEvents.Closed()),
    Saved: ($) =>
      $.evolve({ saving: false }).emit(
        SaveViewEvents.Saved({ name: $.model.name.trim() })
      ),
    Failed: ($, { full }) =>
      $.evolve({
        saving: false,
        error: full
          ? "You already keep the most Saved Views. Delete one first."
          : "Couldn’t save the View. Check your connection and try again.",
      }),
    MovedFocus: ($) => $.model,
  },
  view: (h, model) =>
    h.form
      .class("dialog save-view")
      .attrs({
        role: "dialog",
        "aria-modal": "true",
        "aria-label": "Save View",
      })
      .on("submit", Message.PressedSave(), { preventDefault: true })
      .on("keydown", formKeys, { preventDefault: true })
      .children(
        h.h2.children("Save View"),
        h.p
          .class("muted")
          .children(
            "Keeps this View’s filters and search. It shows in the sidebar and the command palette."
          ),
        h.div.class("field").children(
          h.label
            .class("field-label")
            .attr("for", "save-view-name")
            .children("Name"),
          h.input
            .ref(NameInput)
            .class("input")
            .attrs({
              id: "save-view-name",
              type: "text",
              autocomplete: "off",
              maxlength: "40",
              enterkeyhint: "done",
              "aria-invalid": model.error === null ? undefined : "true",
              "aria-describedby":
                model.error === null ? undefined : NAME_ERROR_ID,
            })
            .value(model.name)
            .on("input", ({ value }) => Message.UpdatedName({ value })),
          model.error === null
            ? null
            : h.p
                .class("field-error")
                .attrs({ id: NAME_ERROR_ID, role: "alert" })
                .children(model.error)
        ),
        h.div.class("dialog-actions").children(
          h.button
            .class("button button-quiet")
            .attr("type", "button")
            .on("click", Message.PressedCancel())
            .children("Cancel"),
          h.button
            .class("button button-primary")
            .attr("type", "submit")
            .children(model.saving ? "Saving…" : "Save")
        )
      ),
});

export const SaveViewDialog = SaveViewDialogNoDeps.pipe(
  Component.provide(SaveView.layer)
);
