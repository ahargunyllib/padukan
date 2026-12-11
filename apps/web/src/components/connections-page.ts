import { ConnectErrorCode } from "@padukan/api";
import type { Connection, Issue } from "@padukan/domain";
import { DateTime, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { ListConnections } from "#api/queries/list-connections";
import { ListIssues, myIssuesArgs } from "#api/queries/list-issues";
import {
  accountNames,
  connectableProviders,
  connectHref,
  providerNames,
} from "#domain/provider";
import { isOpenCategory } from "#domain/status";
import { AppRoute } from "#routes";

const connectErrorText: Record<ConnectErrorCode, string> = {
  access_denied: "Access wasn't granted, so nothing was connected.",
  state_mismatch: "That connect link expired. Try connecting again.",
  invalid_code: "The sign-in wasn't accepted. Try connecting again.",
  provider_unavailable: "The Provider didn't respond. Try again in a minute.",
  no_account:
    "The sign-in didn't reach any account. For GitHub, install the Padukan app on your account or an organization, then connect again.",
};

const initialNotice = (props: {
  readonly connected: string | null;
  readonly connectError: ConnectErrorCode | null;
}) => {
  if (props.connectError !== null) {
    return connectErrorText[props.connectError];
  }

  return props.connected === null ? null : "Connected.";
};

export const ConnectionsPageMessage = UiSchema.TaggedEnum({});

const lastSynced = (connection: Connection) =>
  Option.match(connection.lastSyncedAt, {
    onNone: () => "Not synced yet",
    onSome: (at) =>
      `Synced ${DateTime.formatLocal(at, {
        dateStyle: "medium",
        timeStyle: "short",
      })}`,
  });

const openIssueCount = (
  issues: AsyncResult.AsyncResult<readonly Issue[], unknown>,
  connection: Connection
) =>
  AsyncResult.isSuccess(issues)
    ? issues.value.filter(
        (issue) =>
          issue.connectionId === connection.id &&
          isOpenCategory(issue.status.category)
      ).length
    : null;

/**
 * The Connections page: every connected workspace, each a link to its own
 * page, and the button that connects another. Each workspace is its own
 * Connection.
 */
export const ConnectionsPageNoDeps = Html.component({
  name: "ConnectionsPage",
  props: Schema.Struct({
    connected: Schema.NullOr(Schema.String),
    connectError: Schema.NullOr(ConnectErrorCode),
  }),
  model: Schema.Struct({ notice: Schema.NullOr(Schema.String) }),
  message: ConnectionsPageMessage,
  queries: {
    connections: { query: ListConnections, args: () => ({}) },
    issues: { query: ListIssues, args: () => myIssuesArgs },
  },
}).make({
  init: ($) => ({ notice: initialNotice($.props) }),
  update: {},
  view: (h, model) =>
    h.main
      .class("view view-narrow")
      .attr("aria-labelledby", "view-title")
      .children(
        h.header.class("view-header").children(
          h.div
            .class("view-heading")
            .children(
              h.h1
                .class("view-title")
                .attr("id", "view-title")
                .children("Connections")
            ),
          h.div.class("connect-actions").children(
            connectableProviders.map((provider, index) =>
              h.a
                .key(provider)
                .class(index === 0 ? "button button-primary" : "button")
                .attrs({ href: connectHref(provider), rel: "external" })
                .children(`Connect a ${accountNames[provider]}`)
            )
          )
        ),
        h.p
          .class("view-lede")
          .children(
            "Each Linear workspace and each GitHub account or organization you connect is one Connection. Padukan lists the Issues assigned to you in all of them. Open one to sync, rename or disconnect it."
          ),
        model.notice === null
          ? null
          : h.p.class("notice").attr("role", "status").children(model.notice),
        AsyncResult.match(h.queries.connections, {
          onInitial: () => h.p.class("muted view-note").children("Loading…"),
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
                    h.h2.class("empty-title").children("Nothing connected yet"),
                    h.p
                      .class("muted")
                      .children(
                        "Connect a Linear workspace or a GitHub account to see the Issues assigned to you. Connect Linear again while signed in to another workspace to add that one too. On GitHub, every account where the Padukan app is installed becomes its own Connection."
                      )
                  )
              : h.ul
                  .class("connection-list")
                  .attr("aria-label", "Connections")
                  .children(
                    value.map((connection) => {
                      const open = openIssueCount(h.queries.issues, connection);

                      return h.li
                        .key(connection.id)
                        .class("connection")
                        .attr(
                          "data-highlight",
                          connection.id === h.props.connected ? "" : undefined
                        )
                        .children(
                          h.a
                            .class("connection-link")
                            .attr(
                              "href",
                              AppRoute.Connection.href({
                                params: { id: connection.id },
                              })
                            )
                            .children(
                              h.span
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
                                      `${providerNames[connection.provider]} · ${connection.displayName} · as ${connection.identityName} · ${lastSynced(connection)}`
                                    )
                                ),
                              open === null
                                ? null
                                : h.span
                                    .class("connection-count")
                                    .children(
                                      open === 1
                                        ? "1 open Issue"
                                        : `${open} open Issues`
                                    ),
                              h.span
                                .class("connection-chevron")
                                .attr("aria-hidden", "true")
                            )
                        );
                    })
                  ),
        })
      ),
});

export const ConnectionsPage = ConnectionsPageNoDeps.pipe(
  Component.provide(ListConnections.layer),
  Component.provide(ListIssues.layer)
);
