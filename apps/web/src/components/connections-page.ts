import { ConnectErrorCode } from "@padukan/api";
import type { Connection } from "@padukan/domain";
import { ConnectionId, ConnectionLabel } from "@padukan/domain";
import { DateTime, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand, HtmlKeyboard } from "effect/ui/html";

import { DisconnectConnection } from "#api/disconnect-connection";
import { ListConnections } from "#api/queries/list-connections";
import { RenameConnection } from "#api/rename-connection";

/** The browser leaves the app here, so the Worker can start OAuth. */
export const connectHref = "/connections/linear/authorize";

const connectErrorText: Record<ConnectErrorCode, string> = {
  access_denied: "Linear didn't grant access, so nothing was connected.",
  state_mismatch: "That connect link expired. Try connecting again.",
  invalid_code: "Linear didn't accept the sign-in. Try connecting again.",
  provider_unavailable: "Linear didn't respond. Try again in a minute.",
};

const initialNotice = (props: {
  readonly connected: string | null;
  readonly connectError: ConnectErrorCode | null;
}) => {
  if (props.connectError !== null) {
    return connectErrorText[props.connectError];
  }

  return props.connected === null ? null : "Workspace connected.";
};

const RenameInput = Html.ref("RenameInput", "input");

const Editing = Schema.Struct({ id: ConnectionId, draft: Schema.String });

export const ConnectionsPageMessage = UiSchema.TaggedEnum({
  ClickedRename: { id: ConnectionId, label: Schema.String },
  UpdatedDraft: { draft: Schema.String },
  SubmittedRename: {},
  PressedCancel: {},
  FocusedRenameInput: {},
  SelectedRenameText: {},
  Renamed: {},
  FailedRename: {},
  ClickedDisconnect: { id: ConnectionId },
  ConfirmedDisconnect: { id: ConnectionId },
  Disconnected: {},
  FailedDisconnect: {},
});

const Message = ConnectionsPageMessage;

const renameKeys = HtmlKeyboard.shortcuts([
  { key: "Escape", message: Message.PressedCancel(), whileTyping: true },
]);

const decodeLabel = Schema.decodeUnknownOption(ConnectionLabel);

const lastSynced = (connection: Connection) =>
  Option.match(connection.lastSyncedAt, {
    onNone: () => "Not synced yet",
    onSome: (at) =>
      `Synced ${DateTime.toDateUtc(at).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })}`,
  });

/**
 * The Connections page: connect Linear workspaces, rename them, and
 * disconnect them. Each workspace is its own Connection.
 */
export const ConnectionsPageNoDeps = Html.component({
  name: "ConnectionsPage",
  props: Schema.Struct({
    connected: Schema.NullOr(Schema.String),
    connectError: Schema.NullOr(ConnectErrorCode),
  }),
  model: Schema.Struct({
    editing: Schema.NullOr(Editing),
    confirming: Schema.NullOr(ConnectionId),
    notice: Schema.NullOr(Schema.String),
  }),
  message: ConnectionsPageMessage,
  queries: { connections: { query: ListConnections, args: () => ({}) } },
}).make({
  init: ($) => ({
    editing: null,
    confirming: null,
    notice: initialNotice($.props),
  }),
  update: {
    ClickedRename: ($, { id, label }) =>
      $.set({
        editing: { id, draft: label },
        confirming: null,
        notice: null,
      }).run(
        HtmlCommand.focus(RenameInput, () => Message.FocusedRenameInput())
      ),
    // Typing then replaces the whole label.
    FocusedRenameInput: ($) =>
      $.run(
        HtmlCommand.select(RenameInput, () => Message.SelectedRenameText())
      ),
    SelectedRenameText: ($) => $.model,
    UpdatedDraft: ($, { draft }) =>
      $.model.editing === null
        ? $.model
        : $.evolve({ editing: { id: $.model.editing.id, draft } }),
    SubmittedRename: ($) => {
      const { editing } = $.model;

      if (editing === null) {
        return $.model;
      }

      const label = decodeLabel(editing.draft);

      if (Option.isNone(label)) {
        return $.evolve({
          notice: "A label needs 1 to 40 characters.",
        });
      }

      return $.evolve({ editing: null, notice: null }).run(
        RenameConnection.make({
          params: { id: editing.id },
          payload: { label: label.value },
        }).pipe(
          Command.match({
            onSuccess: () => Message.Renamed(),
            onFailure: () => Message.FailedRename(),
          })
        )
      );
    },
    PressedCancel: ($) => $.evolve({ editing: null, confirming: null }),
    Renamed: ($) => $.model,
    FailedRename: ($) => $.evolve({ notice: "Renaming failed. Try again." }),
    ClickedDisconnect: ($, { id }) =>
      $.evolve({ confirming: id, editing: null, notice: null }),
    ConfirmedDisconnect: ($, { id }) =>
      $.evolve({ confirming: null }).run(
        DisconnectConnection.make({ params: { id } }).pipe(
          Command.match({
            onSuccess: () => Message.Disconnected(),
            onFailure: () => Message.FailedDisconnect(),
          })
        )
      ),
    Disconnected: ($) => $.evolve({ notice: "Disconnected." }),
    FailedDisconnect: ($) =>
      $.evolve({ notice: "Disconnecting failed. Try again." }),
  },
  view: (h, model) =>
    h.main
      .class("view view-narrow")
      .attr("aria-labelledby", "view-title")
      .children(
        h.header
          .class("view-header")
          .children(
            h.div
              .class("view-heading")
              .children(
                h.h1
                  .class("view-title")
                  .attr("id", "view-title")
                  .children("Connections")
              ),
            h.a
              .class("button button-primary")
              .attrs({ href: connectHref, rel: "external" })
              .children("Connect a Linear workspace")
          ),
        h.p
          .class("view-lede")
          .children(
            "Each workspace you connect is one Connection. Padukan lists the Issues assigned to you in all of them."
          ),
        model.notice === null
          ? null
          : h.p.class("notice").attr("role", "status").children(model.notice),
        AsyncResult.match(h.queries.connections, {
          onInitial: () => h.p.class("muted").children("Loading…"),
          onFailure: () =>
            h.p
              .class("alert")
              .attr("role", "alert")
              .children("Couldn't load your Connections. Reload to try again."),
          onSuccess: ({ value }) =>
            value.length === 0
              ? h.div
                  .class("empty")
                  .children(
                    h.h2
                      .class("empty-title")
                      .children("No workspaces connected yet"),
                    h.p
                      .class("muted")
                      .children(
                        "Connect a Linear workspace to see the Issues assigned to you. Connect again while signed in to another workspace to add that one too."
                      )
                  )
              : h.ul
                  .class("connection-list")
                  .attr("aria-label", "Connections")
                  .children(
                    value.map((connection) =>
                      h.li
                        .key(connection.id)
                        .class("connection")
                        .attr(
                          "data-highlight",
                          connection.id === h.props.connected ? "" : undefined
                        )
                        .children(
                          model.editing?.id === connection.id
                            ? h.form
                                .class("connection-rename")
                                .on("submit", Message.SubmittedRename(), {
                                  preventDefault: true,
                                })
                                .children(
                                  h.input
                                    .ref(RenameInput)
                                    .class("input")
                                    .attrs({
                                      type: "text",
                                      "aria-label": `Label for ${connection.displayName}`,
                                      maxlength: "40",
                                    })
                                    .value(model.editing.draft)
                                    .on("input", ({ value: draft }) =>
                                      Message.UpdatedDraft({ draft })
                                    )
                                    .on("keydown", renameKeys, {
                                      preventDefault: true,
                                    }),
                                  h.button
                                    .class("button button-primary")
                                    .attr("type", "submit")
                                    .children("Save"),
                                  h.button
                                    .class("button")
                                    .attr("type", "button")
                                    .on("click", Message.PressedCancel())
                                    .children("Cancel")
                                )
                            : h.div
                                .class("connection-main")
                                .children(
                                  h.span
                                    .class("connection-name")
                                    .children(
                                      h.span
                                        .class("connection-label")
                                        .children(connection.label),
                                      connection.status === "needs_reconnect"
                                        ? h.span
                                            .class("badge badge-warning")
                                            .children("Needs reconnect")
                                        : null
                                    ),
                                  h.span
                                    .class("connection-meta")
                                    .children(
                                      `Linear · ${connection.displayName} · as ${connection.identityName} · ${lastSynced(connection)}`
                                    )
                                ),
                          model.confirming === connection.id
                            ? h.div
                                .class("connection-actions")
                                .attr("role", "group")
                                .attr(
                                  "aria-label",
                                  `Disconnect ${connection.label}?`
                                )
                                .children(
                                  h.span
                                    .class("connection-confirm")
                                    .children(
                                      `Disconnect ${connection.label}? Its Issues leave Padukan.`
                                    ),
                                  h.button
                                    .class("button button-danger")
                                    .attr("type", "button")
                                    .on(
                                      "click",
                                      Message.ConfirmedDisconnect({
                                        id: connection.id,
                                      })
                                    )
                                    .children("Disconnect"),
                                  h.button
                                    .class("button")
                                    .attr("type", "button")
                                    .on("click", Message.PressedCancel())
                                    .children("Keep")
                                )
                            : h.div.class("connection-actions").children(
                                connection.status === "needs_reconnect"
                                  ? h.a
                                      .class("button")
                                      .attrs({
                                        href: connectHref,
                                        rel: "external",
                                      })
                                      .children("Reconnect")
                                  : null,
                                h.button
                                  .class("button button-quiet")
                                  .attr("type", "button")
                                  .on(
                                    "click",
                                    Message.ClickedRename({
                                      id: connection.id,
                                      label: connection.label,
                                    })
                                  )
                                  .children("Rename"),
                                h.button
                                  .class("button button-quiet")
                                  .attr("type", "button")
                                  .on(
                                    "click",
                                    Message.ClickedDisconnect({
                                      id: connection.id,
                                    })
                                  )
                                  .children("Disconnect")
                              )
                        )
                    )
                  ),
        })
      ),
});

export const ConnectionsPage = ConnectionsPageNoDeps.pipe(
  Component.provide(ListConnections.layer),
  Component.provide(RenameConnection.layer),
  Component.provide(DisconnectConnection.layer)
);
