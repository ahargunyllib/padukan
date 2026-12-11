import { ConnectErrorCode } from "@padukan/api";
import type { Connection, Issue, ProviderId } from "@padukan/domain";
import { DateTime, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { ListConnections } from "#api/queries/list-connections";
import { ListIssues, myIssuesArgs } from "#api/queries/list-issues";
import {
  accountNames,
  connectionHints,
  connectHref,
  installHref,
  installLabels,
  isConnectable,
  providerNames,
  providerOrder,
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
 * The Connections page: one section per Provider, each with its own
 * Connections and the button that connects another. Each Connection links to
 * its own page.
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
  view: (h, model) => {
    const row = (connection: Connection) => {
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
              AppRoute.Connection.href({ params: { id: connection.id } })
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
                      `${connection.displayName} · as ${connection.identityName} · ${lastSynced(connection)}`
                    )
                ),
              open === null
                ? null
                : h.span
                    .class("connection-count")
                    .children(
                      open === 1 ? "1 open Issue" : `${open} open Issues`
                    ),
              h.span.class("connection-chevron").attr("aria-hidden", "true")
            )
        );
    };

    const group = (provider: ProviderId) =>
      h.section
        .key(provider)
        .class("page-section")
        .attr("aria-labelledby", `connections-${provider}`)
        .children(
          h.div.class("page-section-header").children(
            h.h2
              .class("page-section-title")
              .attr("id", `connections-${provider}`)
              .children(providerNames[provider]),
            isConnectable(provider)
              ? h.div.class("page-section-actions").children(
                  Option.match(installLabels[provider], {
                    onNone: () => null,
                    onSome: (label) =>
                      h.a
                        .class("button button-quiet")
                        .attrs({ href: installHref(provider), rel: "external" })
                        .children(label),
                  }),
                  h.a
                    .class("button")
                    .attrs({ href: connectHref(provider), rel: "external" })
                    .children(`Connect a ${accountNames[provider]}`)
                )
              : null
          ),
          h.p
            .class("muted page-section-hint")
            .children(connectionHints[provider]),
          AsyncResult.match(h.queries.connections, {
            onInitial: () => h.p.class("muted").children("Loading…"),
            onFailure: () => null,
            onSuccess: ({ value }) => {
              const own = value.filter(
                (connection) => connection.provider === provider
              );

              return own.length === 0
                ? h.p.class("muted").children("Nothing connected yet.")
                : h.ul
                    .class("connection-list")
                    .attr(
                      "aria-label",
                      `${providerNames[provider]} Connections`
                    )
                    .children(own.map(row));
            },
          })
        );

    return h.main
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
              )
          ),
        h.p
          .class("view-lede")
          .children(
            "Padukan lists the Issues assigned to you in every Connection. Open one to sync, rename or disconnect it."
          ),
        model.notice === null
          ? null
          : h.p.class("notice").attr("role", "status").children(model.notice),
        AsyncResult.isFailure(h.queries.connections)
          ? h.p
              .class("alert")
              .attr("role", "alert")
              .children("Couldn't load your Connections. Reload to try again.")
          : null,
        providerOrder.map(group)
      );
  },
});

export const ConnectionsPage = ConnectionsPageNoDeps.pipe(
  Component.provide(ListConnections.layer),
  Component.provide(ListIssues.layer)
);
