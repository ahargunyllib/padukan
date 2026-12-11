import { IssueId, Status } from "@padukan/domain";
import { Function, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiSchema } from "effect/ui";
import {
  Html,
  HtmlCommand,
  HtmlKeyboard,
  HtmlSubscription,
} from "effect/ui/html";

import {
  StatusOptions,
  StatusOptionsOfMany,
} from "#api/queries/status-options";
import type { IssueStatuses, SharedStatus } from "#domain/status";
import { categoryLabels, sharedStatuses } from "#domain/status";
import { FilterMenu } from "#kit/filter-menu";

export const StatusMenuMessage = UiSchema.TaggedEnum({
  PickedValue: { value: Schema.String },
  PressedClose: {},
  PressedTab: {},
  MovedFocus: {},
});

const StatusMove = Schema.Struct({ issueId: IssueId, status: Status });

export const StatusMenuEvents = UiSchema.TaggedEnum({
  /** Each Issue and the Status of its own Provider it moves to. */
  Picked: { moves: Schema.Array(StatusMove) },
  Closed: {},
});

const Message = StatusMenuMessage;

const NoteDialog = Html.ref("StatusMenuNote", "div");

/** `Tab` stays in the note, as it stays in the menu's input. */
const noteKeys = HtmlKeyboard.shortcuts([
  { key: "Tab", message: Message.PressedTab() },
]);

/**
 * The menu without a list: a note such as "Loading Statuses…". It holds
 * focus while it shows, so the keys don't reach the View behind it.
 */
const dialog = (
  h: Html.H<typeof StatusMenuMessage.Type>,
  label: string,
  text: string,
  alert = false
) =>
  h.div
    .ref(NoteDialog)
    .class("menu")
    .attrs({ role: "dialog", "aria-label": label, tabindex: "-1" })
    .on("keydown", noteKeys, { preventDefault: true })
    .children(
      h.p
        .class("menu-empty")
        .attr("role", alert ? "alert" : undefined)
        .children(text)
    );

const sharedOf = (
  result: AsyncResult.AsyncResult<readonly IssueStatuses[], unknown>
): readonly SharedStatus[] =>
  AsyncResult.isSuccess(result) ? sharedStatuses(result.value) : [];

/**
 * The Status menu for one Issue or a selection: the Statuses every Issue's
 * Provider allows, with the current one highlighted. It loads them live, so
 * it shows "Loading…" first. Issues with no Status in common get a note
 * instead of a list.
 */
export const StatusMenuNoDeps = Html.component({
  name: "StatusMenu",
  props: Schema.Struct({
    issueIds: Schema.Array(IssueId),
    /** The key of the Status every Issue is in now, if they share one. */
    current: Schema.NullOr(Schema.String),
  }),
  model: Schema.Struct({}),
  message: StatusMenuMessage,
  events: StatusMenuEvents,
  queries: {
    statuses: {
      query: StatusOptionsOfMany,
      args: ($) => ({ ids: $.props.issueIds }),
    },
  },
}).make({
  // Focuses the note while the Statuses load; the list focuses its input.
  init: ($) =>
    $.set({}).run(HtmlCommand.focus(NoteDialog, () => Message.MovedFocus())),
  update: {
    PickedValue: ($, { value }) => {
      const status = sharedOf($.queries.statuses).find(
        (option) => option.key === value
      );

      return status === undefined
        ? $.model
        : $.emit(StatusMenuEvents.Picked({ moves: status.moves }));
    },
    PressedClose: ($) => $.emit(StatusMenuEvents.Closed()),
    PressedTab: ($) => $.model,
    MovedFocus: ($) => $.model,
  },
  // Without a list there is no input to hear Esc, so listen here.
  subscriptions: ({ queries }) =>
    sharedOf(queries.statuses).length > 0
      ? []
      : [
          HtmlSubscription.keySequences([
            { key: "Escape", message: Message.PressedClose() },
          ]),
        ],
  view: (h) => {
    const many = h.props.issueIds.length > 1;

    const label = many
      ? `Change Status of ${h.props.issueIds.length} Issues`
      : "Change Status";

    return AsyncResult.match(h.queries.statuses, {
      onInitial: () => dialog(h, label, "Loading Statuses…"),
      onFailure: () =>
        dialog(
          h,
          label,
          "Couldn’t load the Statuses. Press Esc and try again.",
          true
        ),
      onSuccess: ({ value }) => {
        const shared = sharedStatuses(value);

        if (shared.length === 0) {
          return dialog(
            h,
            label,
            "These Issues have no Status in common. Press Esc and select Issues from one Source.",
            true
          );
        }

        return FilterMenu(h, {
          key: "status",
          props: {
            label,
            placeholder: many
              ? `Move ${h.props.issueIds.length} Issues to…`
              : "Change Status to…",
            // The category only adds something when the Provider's name
            // differs from it, such as "In Review" under In Progress.
            items: shared.map((status) =>
              status.name === categoryLabels[status.category]
                ? { value: status.key, label: status.name }
                : {
                    value: status.key,
                    label: status.name,
                    hint: categoryLabels[status.category],
                  }
            ),
            selected: h.props.current,
            emptyText: "No Status matches.",
          },
          onEmit: {
            Picked: ({ value: picked }) =>
              Message.PickedValue({ value: picked }),
            Closed: () => Message.PressedClose(),
            // Only the palette looks items up as it filters.
            Filtered: Function.constUndefined,
          },
        });
      },
    });
  },
});

export const StatusMenu = StatusMenuNoDeps.pipe(
  Component.provide(StatusOptionsOfMany.layer),
  Component.provide(StatusOptions.layer)
);
