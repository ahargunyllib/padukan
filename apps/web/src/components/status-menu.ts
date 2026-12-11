import { IssueId, Status } from "@padukan/domain";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";

import { StatusOptions } from "#api/queries/status-options";
import { categoryLabels } from "#domain/status";
import { FilterMenu } from "#kit/filter-menu";

export const StatusMenuMessage = UiSchema.TaggedEnum({
  PickedValue: { value: Schema.String },
  PressedClose: {},
});

export const StatusMenuEvents = UiSchema.TaggedEnum({
  Picked: { status: Status },
  Closed: {},
});

const Message = StatusMenuMessage;

/**
 * The Status menu for one Issue: the Statuses its Provider allows, with the
 * current one highlighted. It loads them live, so it shows "Loading…" first.
 */
export const StatusMenuNoDeps = Html.component({
  name: "StatusMenu",
  props: Schema.Struct({ issueId: IssueId, current: Schema.String }),
  model: Schema.Struct({}),
  message: StatusMenuMessage,
  events: StatusMenuEvents,
  queries: {
    statuses: {
      query: StatusOptions,
      args: ($) => ({ params: { id: $.props.issueId } }),
    },
  },
}).make({
  init: () => ({}),
  update: {
    PickedValue: ($, { value }) => {
      const statuses = AsyncResult.isSuccess($.queries.statuses)
        ? $.queries.statuses.value
        : [];

      const status = statuses.find((option) => option.externalId === value);

      return status === undefined
        ? $.model
        : $.emit(StatusMenuEvents.Picked({ status }));
    },
    PressedClose: ($) => $.emit(StatusMenuEvents.Closed()),
  },
  // While the list loads there is no input to hear Esc, so listen here.
  subscriptions: ({ queries }) =>
    AsyncResult.isSuccess(queries.statuses)
      ? []
      : [
          HtmlSubscription.keySequences([
            { key: "Escape", message: Message.PressedClose() },
          ]),
        ],
  view: (h) =>
    AsyncResult.match(h.queries.statuses, {
      onInitial: () =>
        h.div
          .class("menu")
          .attrs({ role: "dialog", "aria-label": "Change Status" })
          .children(h.p.class("menu-empty").children("Loading Statuses…")),
      onFailure: () =>
        h.div
          .class("menu")
          .attrs({ role: "dialog", "aria-label": "Change Status" })
          .children(
            h.p
              .class("menu-empty")
              .attr("role", "alert")
              .children("Couldn't load the Statuses. Press Esc and try again.")
          ),
      onSuccess: ({ value }) =>
        FilterMenu(h, {
          key: "status",
          props: {
            label: "Change Status",
            placeholder: "Change Status to…",
            // The category only adds something when the Provider's name
            // differs from it, such as "In Review" under In Progress.
            items: value.map((status) =>
              status.name === categoryLabels[status.category]
                ? { value: status.externalId, label: status.name }
                : {
                    value: status.externalId,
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
          },
        }),
    }),
});

export const StatusMenu = StatusMenuNoDeps.pipe(
  Component.provide(StatusOptions.layer)
);
