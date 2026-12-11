import type { Connection, Issue, Source } from "@padukan/domain";
import { ConnectionId, ConnectionLabel } from "@padukan/domain";
import { DateTime, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiSchema } from "effect/ui";
import type { View } from "effect/ui";
import { Html, HtmlCommand, HtmlKeyboard } from "effect/ui/html";

import { DisconnectConnection } from "#api/disconnect-connection";
import { ListConnections } from "#api/queries/list-connections";
import { ListIssues, myIssuesArgs } from "#api/queries/list-issues";
import { ListSources } from "#api/queries/list-sources";
import { RenameConnection } from "#api/rename-connection";
import { SyncConnectionNow } from "#api/sync-connection";
import { openCategories } from "#domain/issue-view";
import { connectHref, isConnectable, providerNames } from "#domain/provider";
import { categoryLabels, isOpenCategory } from "#domain/status";
import { AppRoute } from "#routes";
import type { MyIssuesRoute } from "#routes";

const AppNavigation = Router.navigable(AppRoute);

const RenameInput = Html.ref("ConnectionRenameInput", "input");

export const ConnectionPageMessage = UiSchema.TaggedEnum({
  ClickedSync: {},
  Synced: {
    outcome: Schema.Literals(["synced", "skipped"]),
    changed: Schema.Int,
  },
  FailedSync: {},
  ClickedRename: {},
  UpdatedDraft: { draft: Schema.String },
  SubmittedRename: {},
  PressedCancel: {},
  FocusedRenameInput: {},
  SelectedRenameText: {},
  Renamed: {},
  FailedRename: {},
  ClickedDisconnect: {},
  ConfirmedDisconnect: {},
  Disconnected: {},
  FailedDisconnect: {},
});

const Message = ConnectionPageMessage;

type ConnectionPageMessage = typeof ConnectionPageMessage.Type;

const renameKeys = HtmlKeyboard.shortcuts([
  { key: "Escape", message: Message.PressedCancel(), whileTyping: true },
]);

const decodeLabel = Schema.decodeUnknownOption(ConnectionLabel);

/** Which account the Connection is, under its title. */
const ledeOf = (connection: Connection) => {
  const provider = providerNames[connection.provider];

  return isConnectable(connection.provider)
    ? `${provider} workspace ${connection.displayName}, signed in as ${connection.identityName}.`
    : `Your own list in ${provider}, for ${connection.identityName}. Add to it with c.`;
};

const syncedText = (connection: Connection) =>
  Option.match(connection.lastSyncedAt, {
    onNone: () => "Not synced yet",
    onSome: (at) =>
      DateTime.formatLocal(at, { dateStyle: "medium", timeStyle: "short" }),
  });

/** My Issues, filtered, such as to one Connection's Todo Issues. */
const issuesHref = (search: MyIssuesRoute["search"]) =>
  AppRoute.MyIssues.href({ search });

const loaded = <A>(result: AsyncResult.AsyncResult<readonly A[], unknown>) =>
  AsyncResult.isSuccess(result) ? result.value : [];

/** A fact about the Connection: a name and its value. */
const fact = <M>(h: Html.H<M>, name: string, value: string) =>
  h.div
    .key(name)
    .class("fact")
    .children(h.dt.children(name), h.dd.children(value));

const sourceName = (source: Source) =>
  Option.match(source.key, {
    onNone: () => source.name,
    onSome: (key) => `${source.name} (${key})`,
  });

/**
 * One Connection: what it is, who the User is in it, the open Issues
 * assigned to them by Status Category and by Source, each a link into a
 * filtered My Issues, and its Actions: sync, rename and disconnect.
 */
export const ConnectionPageNoDeps = Html.component({
  name: "ConnectionPage",
  props: Schema.Struct({ id: ConnectionId }),
  model: Schema.Struct({
    /** The label being typed, while renaming. */
    draft: Schema.NullOr(Schema.String),
    confirming: Schema.Boolean,
    syncing: Schema.Boolean,
    notice: Schema.NullOr(Schema.String),
  }),
  message: ConnectionPageMessage,
  queries: {
    connections: { query: ListConnections, args: () => ({}) },
    sources: { query: ListSources, args: () => ({}) },
    issues: { query: ListIssues, args: () => myIssuesArgs },
  },
}).make({
  init: () => ({
    draft: null,
    confirming: false,
    syncing: false,
    notice: null,
  }),
  update: {
    ClickedSync: ($) =>
      $.model.syncing
        ? $.model
        : $.evolve({ syncing: true, notice: null }).run(
            SyncConnectionNow.make({ params: { id: $.props.id } }).pipe(
              Command.match({
                onSuccess: ({ outcome, changed }) =>
                  Message.Synced({ outcome, changed }),
                onFailure: () => Message.FailedSync(),
              })
            )
          ),
    Synced: ($, { outcome, changed }) => {
      let notice = "Up to date. It synced less than a minute ago.";

      if (outcome === "synced") {
        notice =
          changed === 0
            ? "Synced. Nothing changed."
            : `Synced. ${changed} ${changed === 1 ? "Issue" : "Issues"} changed.`;
      }

      return $.evolve({ syncing: false, notice });
    },
    FailedSync: ($) =>
      $.evolve({
        syncing: false,
        notice: "Syncing failed. The Provider may be down; try again soon.",
      }),
    ClickedRename: ($) => {
      const connection = loaded($.queries.connections).find(
        (c) => c.id === $.props.id
      );

      return connection === undefined
        ? $.model
        : $.evolve({
            draft: connection.label,
            confirming: false,
            notice: null,
          }).run(
            HtmlCommand.focus(RenameInput, () => Message.FocusedRenameInput())
          );
    },
    // Typing then replaces the whole label.
    FocusedRenameInput: ($) =>
      $.run(
        HtmlCommand.select(RenameInput, () => Message.SelectedRenameText())
      ),
    SelectedRenameText: ($) => $.model,
    UpdatedDraft: ($, { draft }) =>
      $.model.draft === null ? $.model : $.evolve({ draft }),
    SubmittedRename: ($) => {
      if ($.model.draft === null) {
        return $.model;
      }

      const label = decodeLabel($.model.draft);

      if (Option.isNone(label)) {
        return $.evolve({ notice: "A label needs 1 to 40 characters." });
      }

      return $.evolve({ draft: null, notice: null }).run(
        RenameConnection.make({
          params: { id: $.props.id },
          payload: { label: label.value },
        }).pipe(
          Command.match({
            onSuccess: () => Message.Renamed(),
            onFailure: () => Message.FailedRename(),
          })
        )
      );
    },
    PressedCancel: ($) => $.evolve({ draft: null, confirming: false }),
    Renamed: ($) => $.evolve({ notice: "Renamed." }),
    FailedRename: ($) => $.evolve({ notice: "Renaming failed. Try again." }),
    ClickedDisconnect: ($) =>
      $.evolve({ confirming: true, draft: null, notice: null }),
    ConfirmedDisconnect: ($) =>
      $.evolve({ confirming: false }).run(
        DisconnectConnection.make({ params: { id: $.props.id } }).pipe(
          Command.match({
            onSuccess: () => Message.Disconnected(),
            onFailure: () => Message.FailedDisconnect(),
          })
        )
      ),
    Disconnected: ($) =>
      $.run(AppNavigation.Connections.push({}).pipe(Command.asNoop)),
    FailedDisconnect: ($) =>
      $.evolve({ notice: "Disconnecting failed. Try again." }),
  },
  view: (h, model) => {
    const back = h.a
      .class("breadcrumb")
      .attr("href", AppRoute.Connections.href({}))
      .children(
        h.span.attr("aria-hidden", "true").children("←"),
        "Connections"
      );

    const page = (
      content: readonly (View.Content<ConnectionPageMessage> | null)[]
    ) =>
      h.main
        .class("view view-narrow connection-page")
        .attr("aria-labelledby", "view-title")
        .children(content);

    if (!AsyncResult.isSuccess(h.queries.connections)) {
      return page([
        h.header.class("view-header").children(back),
        AsyncResult.isFailure(h.queries.connections)
          ? h.p
              .class("alert view-note")
              .attr("role", "alert")
              .children("Couldn't load this Connection. Reload to try again.")
          : h.p.class("muted view-note").children("Loading…"),
      ]);
    }

    const connection = h.queries.connections.value.find(
      (c) => c.id === h.props.id
    );

    if (connection === undefined) {
      return page([
        h.header.class("view-header").children(back),
        h.div
          .class("empty")
          .children(
            h.h1
              .class("empty-title")
              .attr("id", "view-title")
              .children("This Connection isn't here"),
            h.p.class("muted").children("It may have been disconnected."),
            h.a
              .class("button")
              .attr("href", AppRoute.Connections.href({}))
              .children("See your Connections")
          ),
      ]);
    }

    const provider = providerNames[connection.provider];
    const needsReconnect = connection.status === "needs_reconnect";

    const issues: readonly Issue[] = loaded(h.queries.issues).filter(
      (issue) =>
        issue.connectionId === connection.id &&
        isOpenCategory(issue.status.category)
    );

    const sources = loaded(h.queries.sources).filter(
      (source) => source.connectionId === connection.id
    );

    const countIn = (predicate: (issue: Issue) => boolean) =>
      issues.filter(predicate).length;

    const title =
      model.draft === null
        ? h.h1
            .class("view-title connection-title")
            .attr("id", "view-title")
            .children(
              connection.label,
              needsReconnect
                ? h.span
                    .class("badge badge-warning")
                    .children("Needs reconnect")
                : null
            )
        : h.form
            .class("connection-rename")
            .on("submit", Message.SubmittedRename(), { preventDefault: true })
            .children(
              h.h1
                .class("visually-hidden")
                .attr("id", "view-title")
                .children(`Rename ${connection.label}`),
              h.input
                .ref(RenameInput)
                .class("input")
                .attrs({
                  type: "text",
                  "aria-label": `Label for ${connection.displayName}`,
                  maxlength: "40",
                })
                .value(model.draft)
                .on("input", ({ value: draft }) =>
                  Message.UpdatedDraft({ draft })
                )
                .on("keydown", renameKeys, { preventDefault: true }),
              h.button
                .class("button button-primary")
                .attr("type", "submit")
                .children("Save"),
              h.button
                .class("button")
                .attr("type", "button")
                .on("click", Message.PressedCancel())
                .children("Cancel")
            );

    // The Native Connection has no sign-in to renew and can't be disconnected.
    const connectable = Option.liftPredicate(
      connection.provider,
      isConnectable
    );

    const reconnect = Option.map(
      Option.filter(connectable, () => needsReconnect),
      (id) =>
        h.a
          .class("button button-primary")
          .attrs({ href: connectHref(id), rel: "external" })
          .children("Reconnect")
    );

    const actions = h.div.class("connection-actions").children(
      Option.isSome(reconnect)
        ? reconnect.value
        : h.button
            .class("button")
            .attrs({
              type: "button",
              "aria-busy": model.syncing ? "true" : undefined,
            })
            .on("click", Message.ClickedSync())
            .children(model.syncing ? "Syncing…" : "Sync now"),
      model.draft === null
        ? h.button
            .class("button button-quiet")
            .attr("type", "button")
            .on("click", Message.ClickedRename())
            .children("Rename")
        : null,
      Option.isSome(connectable)
        ? h.button
            .class("button button-quiet")
            .attr("type", "button")
            .on("click", Message.ClickedDisconnect())
            .children("Disconnect")
        : null
    );

    return page([
      h.header
        .class("view-header connection-header")
        .children(
          back,
          h.div.class("connection-heading").children(title, actions)
        ),
      h.p.class("view-lede").children(ledeOf(connection)),
      model.confirming
        ? h.div
            .class("confirm")
            .attr("role", "group")
            .attr("aria-label", `Disconnect ${connection.label}?`)
            .children(
              h.p.children(
                `Disconnect ${connection.label}? Its Issues leave Padukan. Nothing changes in ${provider}.`
              ),
              h.div
                .class("confirm-actions")
                .children(
                  h.button
                    .class("button button-danger")
                    .attr("type", "button")
                    .on("click", Message.ConfirmedDisconnect())
                    .children("Disconnect"),
                  h.button
                    .class("button")
                    .attr("type", "button")
                    .on("click", Message.PressedCancel())
                    .children("Keep")
                )
            )
        : null,
      model.notice === null
        ? null
        : h.p.class("notice").attr("role", "status").children(model.notice),
      h.section
        .class("page-section")
        .attr("aria-labelledby", "open-issues-title")
        .children(
          h.div.class("page-section-header").children(
            h.h2
              .class("page-section-title")
              .attr("id", "open-issues-title")
              .children(
                "Open Issues assigned to you",
                h.span.class("count").children(String(issues.length))
              ),
            issues.length === 0
              ? null
              : h.a
                  .class("link-button")
                  .attr("href", issuesHref({ connection: [connection.id] }))
                  .children("See them in My Issues")
          ),
          h.ul.class("stat-list").children(
            openCategories.map((category) =>
              h.li.key(category).children(
                h.a
                  .class("stat")
                  .attrs({
                    href: issuesHref({
                      connection: [connection.id],
                      category: [category],
                    }),
                    "data-category": category,
                  })
                  .children(
                    h.span
                      .class("stat-label")
                      .children(
                        h.span.class("status-icon").attr("aria-hidden", "true"),
                        categoryLabels[category]
                      ),
                    h.span
                      .class("stat-value")
                      .children(
                        String(
                          countIn((issue) => issue.status.category === category)
                        )
                      )
                  )
              )
            )
          )
        ),
      h.section
        .class("page-section")
        .attr("aria-labelledby", "details-title")
        .children(
          h.h2
            .class("page-section-title")
            .attr("id", "details-title")
            .children("Details"),
          h.dl
            .class("facts")
            .children(
              fact(h, "Provider", provider),
              fact(h, "Workspace", connection.displayName),
              fact(h, "Signed in as", connection.identityName),
              fact(
                h,
                "Status",
                needsReconnect
                  ? `Needs reconnect: ${provider} refused the sign-in`
                  : "Active"
              ),
              fact(h, "Last synced", syncedText(connection))
            )
        ),
      h.section
        .class("page-section")
        .attr("aria-labelledby", "sources-title")
        .children(
          h.div.class("page-section-header").children(
            h.h2
              .class("page-section-title")
              .attr("id", "sources-title")
              .children(
                "Sources",
                h.span.class("count").children(String(sources.length))
              ),
            sources.length === 0
              ? null
              : h.a
                  .class("link-button")
                  .attr("href", AppRoute.Sources.href({}))
                  .children("Follow or unfollow")
          ),
          sources.length === 0
            ? h.p
                .class("muted")
                .children(
                  AsyncResult.isSuccess(h.queries.sources)
                    ? `No Sources yet. They appear after the first sync with ${provider}.`
                    : "Loading…"
                )
            : h.ul
                .class("source-list")
                .attr("aria-label", "Sources")
                .children(
                  sources.map((source) => {
                    const open = countIn(
                      (issue) => issue.sourceId === source.id
                    );

                    return h.li.key(source.id).children(
                      h.a
                        .class("source-row")
                        .attr(
                          "href",
                          AppRoute.Source.href({ params: { id: source.id } })
                        )
                        .children(
                          h.span
                            .class("source-name")
                            .children(
                              sourceName(source),
                              source.followed
                                ? h.span
                                    .class("badge badge-quiet")
                                    .children("Followed")
                                : null
                            ),
                          h.span
                            .class("source-count")
                            .children(
                              open === 0
                                ? "None assigned to you"
                                : `${open} assigned to you`
                            )
                        )
                    );
                  })
                )
        ),
    ]);
  },
});

export const ConnectionPage = ConnectionPageNoDeps.pipe(
  Component.provide(ListConnections.layer),
  Component.provide(ListSources.layer),
  Component.provide(ListIssues.layer),
  Component.provide(RenameConnection.layer),
  Component.provide(DisconnectConnection.layer),
  Component.provide(SyncConnectionNow.layer)
);
