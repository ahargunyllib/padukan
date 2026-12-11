import type { Connection, Issue, Source } from "@padukan/domain";
import { ConnectionId, ConnectionLabel } from "@padukan/domain";
import { DateTime, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, UiSchema } from "effect/ui";
import type { View } from "effect/ui";
import { Html, HtmlCommand, HtmlKeyboard } from "effect/ui/html";

import { DisconnectConnection } from "#api/disconnect-connection";
import { ListConnections } from "#api/queries/list-connections";
import { ListIssues, myIssuesArgs } from "#api/queries/list-issues";
import { ListSources } from "#api/queries/list-sources";
import { RenameConnection } from "#api/rename-connection";
import { SyncConnectionNow } from "#api/sync-connection";
import { openCategories } from "#domain/issue-view";
import {
  accountNouns,
  connectHref,
  isConnectable,
  providerNames,
} from "#domain/provider";
import { categoryLabels, isOpenCategory } from "#domain/status";
import { AppRoute } from "#routes";
import type { MyIssuesRoute } from "#routes";

const AppNavigation = Router.navigable(AppRoute);

const RenameInput = Html.ref("ConnectionRenameInput", "input");
const RenameButton = Html.ref("ConnectionRenameButton", "button");
const DisconnectButton = Html.ref("ConnectionDisconnectButton", "button");
const KeepButton = Html.ref("ConnectionKeepButton", "button");

const RENAME_ERROR_ID = "connection-rename-error";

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
  MovedFocus: {},
  ClickedDisconnect: {},
  ConfirmedDisconnect: {},
  Disconnected: {},
  FailedDisconnect: {},
});

const Message = ConnectionPageMessage;

type ConnectionPageMessage = typeof ConnectionPageMessage.Type;

/** `Esc` leaves the rename field or the Disconnect confirm. */
const cancelKeys = HtmlKeyboard.shortcuts([
  { key: "Escape", message: Message.PressedCancel(), whileTyping: true },
]);

const decodeLabel = Schema.decodeUnknownOption(ConnectionLabel);

/** Which account the Connection is, under its title. */
const ledeOf = (connection: Connection) => {
  const provider = providerNames[connection.provider];

  return isConnectable(connection.provider)
    ? `${provider} ${accountNouns[connection.provider]} ${connection.displayName}, signed in as ${connection.identityName}.`
    : `Your own list in ${provider}, for ${connection.identityName}. Add to it with c.`;
};

/** "workspace" as a fact's name: "Workspace". */
const capitalized = (word: string) =>
  `${word.charAt(0).toUpperCase()}${word.slice(1)}`;

const focusRenameButton = HtmlCommand.focus(RenameButton, () =>
  Message.MovedFocus()
);

const focusRenameInput = HtmlCommand.focus(RenameInput, () =>
  Message.MovedFocus()
);

const focusDisconnectButton = HtmlCommand.focus(DisconnectButton, () =>
  Message.MovedFocus()
);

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

const ConnectionPageModel = Schema.Struct({
  /** The label being typed, while renaming. */
  draft: Schema.NullOr(Schema.String),
  /** Whether the new label is being saved. */
  renaming: Schema.Boolean,
  /** Why the label wasn't saved. Shown under the label field. */
  renameError: Schema.NullOr(Schema.String),
  confirming: Schema.Boolean,
  disconnecting: Schema.Boolean,
  syncing: Schema.Boolean,
  /** A success to confirm, such as a sync. */
  notice: Schema.NullOr(Schema.String),
  /** A failure, such as a sync that didn't go through. */
  alert: Schema.NullOr(Schema.String),
});

type ConnectionPageModel = typeof ConnectionPageModel.Type;

type H = Html.H<ConnectionPageMessage>;

/** The label field that takes the title's place while renaming. */
const renameForm = (
  h: H,
  draft: string,
  model: ConnectionPageModel,
  connection: Connection
) =>
  h.form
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
          autocomplete: "off",
          enterkeyhint: "done",
          "data-1p-ignore": "",
          "aria-invalid": model.renameError === null ? undefined : "true",
          "aria-describedby":
            model.renameError === null ? undefined : RENAME_ERROR_ID,
        })
        .value(draft)
        .on("input", ({ value }) => Message.UpdatedDraft({ draft: value }))
        .on("keydown", cancelKeys, { preventDefault: true }),
      h.button
        .class("button button-quiet")
        .attrs({
          type: "button",
          "aria-disabled": model.renaming ? "true" : undefined,
        })
        .on("click", Message.PressedCancel())
        .children("Cancel"),
      // aria-disabled, not disabled, so focus stays on the button.
      h.button
        .class("button button-primary")
        .attrs({
          type: "submit",
          "aria-busy": model.renaming ? "true" : undefined,
          "aria-disabled": model.renaming ? "true" : undefined,
        })
        .children(model.renaming ? "Saving…" : "Save"),
      model.renameError === null
        ? null
        : h.p
            .class("field-error")
            .attrs({ id: RENAME_ERROR_ID, role: "alert" })
            .children(model.renameError)
    );

/** The Disconnect confirm. It opens on Keep, the safe choice. */
const disconnectConfirm = (
  h: H,
  model: ConnectionPageModel,
  connection: Connection
) =>
  h.div
    .class("confirm")
    .attr("role", "group")
    .attr("aria-label", `Disconnect ${connection.label}?`)
    .on("keydown", cancelKeys)
    .children(
      h.p.children(
        `Disconnect ${connection.label}? Its Issues leave Padukan. Nothing changes in ${providerNames[connection.provider]}.`
      ),
      h.div.class("confirm-actions").children(
        // aria-disabled, not disabled, so focus stays on the button.
        h.button
          .ref(KeepButton)
          .class("button button-quiet")
          .attrs({
            type: "button",
            "aria-disabled": model.disconnecting ? "true" : undefined,
          })
          .on("click", Message.PressedCancel())
          .children("Keep"),
        h.button
          .class("button button-danger")
          .attrs({
            type: "button",
            "aria-busy": model.disconnecting ? "true" : undefined,
            "aria-disabled": model.disconnecting ? "true" : undefined,
          })
          .on("click", Message.ConfirmedDisconnect())
          .children(model.disconnecting ? "Disconnecting…" : "Disconnect")
      )
    );

/** The live regions stay mounted; only what is in them changes. */
const liveRegions = (h: H, model: ConnectionPageModel) => [
  h.div
    .class("live-region")
    .attr("role", "status")
    .children(
      model.notice === null ? null : h.p.class("notice").children(model.notice)
    ),
  h.div
    .class("live-region")
    .attr("role", "alert")
    .children(
      model.alert === null ? null : h.p.class("alert").children(model.alert)
    ),
];

/**
 * One Connection: what it is, who the User is in it, the open Issues
 * assigned to them by Status Category and by Source, each a link into a
 * filtered My Issues, and its Actions: sync, rename and disconnect.
 */
export const ConnectionPageNoDeps = Html.component({
  name: "ConnectionPage",
  props: Schema.Struct({ id: ConnectionId }),
  model: ConnectionPageModel,
  message: ConnectionPageMessage,
  queries: {
    connections: { query: ListConnections, args: () => ({}) },
    sources: { query: ListSources, args: () => ({}) },
    issues: { query: ListIssues, args: () => myIssuesArgs },
  },
}).make({
  init: () => ({
    draft: null,
    renaming: false,
    renameError: null,
    confirming: false,
    disconnecting: false,
    syncing: false,
    notice: null,
    alert: null,
  }),
  update: {
    ClickedSync: ($) =>
      $.model.syncing
        ? $.model
        : $.evolve({ syncing: true, notice: null, alert: null }).run(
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
        alert: "Syncing failed. The Provider may be down; try again soon.",
      }),
    ClickedRename: ($) => {
      const connection = loaded($.queries.connections).find(
        (c) => c.id === $.props.id
      );

      return connection === undefined
        ? $.model
        : $.evolve({
            draft: connection.label,
            renameError: null,
            confirming: false,
            notice: null,
            alert: null,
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
      $.model.draft === null || $.model.renaming
        ? $.model
        : $.evolve({ draft, renameError: null }),
    SubmittedRename: ($) => {
      if ($.model.draft === null || $.model.renaming) {
        return $.model;
      }

      const label = decodeLabel($.model.draft);

      if (Option.isNone(label)) {
        return $.evolve({
          renameError: "A label needs 1 to 40 characters.",
        }).run(focusRenameInput);
      }

      // The draft stays until the Worker saves it, so a failure keeps it.
      return $.evolve({ renaming: true, renameError: null, notice: null }).run(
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
    // Focus goes back to the button that opened the field or the confirm.
    PressedCancel: ($) => {
      if ($.model.renaming || $.model.disconnecting) {
        return $.model;
      }

      if ($.model.draft !== null) {
        return $.evolve({ draft: null, renameError: null }).run(
          focusRenameButton
        );
      }

      return $.model.confirming
        ? $.evolve({ confirming: false }).run(focusDisconnectButton)
        : $.model;
    },
    Renamed: ($) =>
      $.evolve({ draft: null, renaming: false, notice: "Renamed." }).run(
        focusRenameButton
      ),
    FailedRename: ($) =>
      $.evolve({
        renaming: false,
        renameError: "Renaming failed. Try again.",
      }).run(focusRenameInput),
    MovedFocus: ($) => $.model,
    // The confirm opens on Keep, the safe choice.
    ClickedDisconnect: ($) =>
      $.evolve({
        confirming: true,
        draft: null,
        renameError: null,
        notice: null,
        alert: null,
      }).run(HtmlCommand.focus(KeepButton, () => Message.MovedFocus())),
    ConfirmedDisconnect: ($) =>
      $.model.disconnecting
        ? $.model
        : $.evolve({ disconnecting: true }).run(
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
      $.evolve({
        confirming: false,
        disconnecting: false,
        alert: "Disconnecting failed. Try again.",
      }).run(focusDisconnectButton),
  },
  head: ($) => {
    const connection = AsyncResult.isSuccess($.queries.connections)
      ? $.queries.connections.value.find((c) => c.id === $.props.id)
      : undefined;

    if (connection !== undefined) {
      return [Head.title(connection.label)];
    }

    return [
      Head.title(
        AsyncResult.isSuccess($.queries.connections)
          ? "Connection not found"
          : "Connection"
      ),
    ];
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
              .children("Couldn’t load this Connection. Reload to try again.")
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
              .children("This Connection isn’t here"),
            h.p.class("muted").children("It may have been disconnected."),
            h.a
              .class("button")
              .attr("href", AppRoute.Connections.href({}))
              .children("Go to Connections")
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

    const sourcesLoaded = AsyncResult.isSuccess(h.queries.sources);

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
        : renameForm(h, model.draft, model, connection);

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
            .ref(RenameButton)
            .class("button button-quiet")
            .attr("type", "button")
            .on("click", Message.ClickedRename())
            .children("Rename")
        : null
    );

    // At the end of the page, away from the everyday Actions. The confirm
    // takes the button's place.
    const disconnect = Option.isSome(connectable)
      ? h.section
          .class("page-section")
          .attr("aria-labelledby", "disconnect-title")
          .children(
            h.h2
              .class("page-section-title")
              .attr("id", "disconnect-title")
              .children("Disconnect"),
            model.confirming
              ? disconnectConfirm(h, model, connection)
              : h.div
                  .class("connection-disconnect")
                  .children(
                    h.p
                      .class("muted")
                      .children(
                        `Its Issues leave Padukan. Nothing changes in ${provider}, and you can connect it again later.`
                      ),
                    h.button
                      .ref(DisconnectButton)
                      .class("button")
                      .attr("type", "button")
                      .on("click", Message.ClickedDisconnect())
                      .children("Disconnect")
                  )
          )
      : null;

    return page([
      h.header
        .class("view-header connection-header")
        .children(
          back,
          h.div.class("connection-heading").children(title, actions)
        ),
      h.p.class("view-lede").children(ledeOf(connection)),
      ...liveRegions(h, model),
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
              fact(
                h,
                capitalized(accountNouns[connection.provider]),
                connection.displayName
              ),
              fact(h, "Signed in as", connection.identityName),
              fact(
                h,
                "Access",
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
                sourcesLoaded
                  ? h.span.class("count").children(String(sources.length))
                  : null
              ),
            sources.length === 0
              ? null
              : h.a
                  .class("link-button")
                  .attr("href", AppRoute.Sources.href({}))
                  .children("Follow or unfollow")
          ),
          AsyncResult.match(h.queries.sources, {
            onInitial: () => h.p.class("muted").children("Loading…"),
            onFailure: () =>
              h.p
                .class("alert")
                .attr("role", "alert")
                .children(
                  "Couldn’t load this Connection’s Sources. Reload to try again."
                ),
            onSuccess: () =>
              sources.length === 0
                ? h.p
                    .class("muted")
                    .children(
                      `No Sources yet. They appear after the first sync with ${provider}.`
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
                              AppRoute.Source.href({
                                params: { id: source.id },
                              })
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
                    ),
          })
        ),
      disconnect,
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
