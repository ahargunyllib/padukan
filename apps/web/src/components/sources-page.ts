import type { Connection, Source } from "@padukan/domain";
import { SourceId } from "@padukan/domain";
import { Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, UiSchema } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";

import { FollowSource } from "#api/follow-source";
import { ListConnections } from "#api/queries/list-connections";
import { ListSources } from "#api/queries/list-sources";
import { SyncConnection } from "#api/sync-connection";
import { connectionLabel } from "#domain/issue-view";
import { ModKey } from "#domain/shortcut";
import { Keycaps } from "#kit/keycaps";
import { AppRoute } from "#routes";

const AppNavigation = Router.navigable(AppRoute);

export const SourcesPageMessage = UiSchema.TaggedEnum({
  PressedNext: {},
  PressedPrevious: {},
  PressedToggle: {},
  PressedOpen: {},
  ClickedToggle: { id: SourceId },
  ScrolledToFocus: {},
  Followed: { source: Schema.Struct({ id: SourceId }) },
  FailedFollow: { name: Schema.String },
});

const Message = SourcesPageMessage;

/** The focused row, which focus scrolls to. */
const FocusedSource = Html.ref("FocusedSource", "li");

const scroll = HtmlCommand.scrollIntoView(
  FocusedSource,
  () => Message.ScrolledToFocus(),
  { block: "nearest" }
);

interface ConnectionSources {
  readonly connection: Connection;
  readonly sources: readonly Source[];
}

const loaded = <A>(result: AsyncResult.AsyncResult<readonly A[], unknown>) =>
  AsyncResult.isSuccess(result) ? result.value : [];

/** Sources under their Connections, in the order the Worker lists them. */
const byConnection = (
  connections: readonly Connection[],
  sources: readonly Source[]
): readonly ConnectionSources[] =>
  connections.flatMap((connection) => {
    const own = sources.filter(
      (source) => source.connectionId === connection.id
    );

    return own.length === 0 ? [] : [{ connection, sources: own }];
  });

const sourceKey = (source: Source) => Option.getOrUndefined(source.key);

/** Follows or unfollows, then syncs at once so a new Source fills in. */
const follow = (source: Source, followed: boolean) =>
  FollowSource.make({ params: { id: source.id }, payload: { followed } }).pipe(
    Command.match({
      onSuccess: () => Message.Followed({ source: { id: source.id } }),
      onFailure: () => Message.FailedFollow({ name: source.name }),
    })
  );

/**
 * The Sources page: every Source of every Connection, each one followed or
 * not. A Followed Source is synced in full, so its unassigned Issues reach
 * Unassigned and it gets its own View. `j`/`k` move, `Space` follows or
 * unfollows, `Enter` opens the Source.
 */
export const SourcesPageNoDeps = Html.component({
  name: "SourcesPage",
  props: Schema.Struct({ active: Schema.Boolean, mod: ModKey }),
  model: Schema.Struct({
    focused: Schema.NullOr(SourceId),
    notice: Schema.NullOr(Schema.String),
  }),
  message: SourcesPageMessage,
  queries: {
    connections: { query: ListConnections, args: () => ({}) },
    sources: { query: ListSources, args: () => ({}) },
  },
}).make({
  init: () => ({ focused: null, notice: null }),
  update: {
    PressedNext: ($) => {
      const rows = loaded($.queries.sources);
      const at = rows.findIndex((source) => source.id === $.model.focused);
      const next = rows[Math.min(at + 1, rows.length - 1)];

      return next === undefined
        ? $.model
        : $.evolve({ focused: next.id }).run(scroll);
    },
    PressedPrevious: ($) => {
      const rows = loaded($.queries.sources);
      const at = rows.findIndex((source) => source.id === $.model.focused);
      const previous = rows[Math.max(at - 1, 0)];

      return previous === undefined
        ? $.model
        : $.evolve({ focused: previous.id }).run(scroll);
    },
    PressedToggle: ($) => {
      const rows = loaded($.queries.sources);

      const source = rows.find((row) => row.id === $.model.focused) ?? rows[0];

      return source === undefined
        ? $.model
        : $.evolve({ focused: source.id, notice: null }).run(
            follow(source, !source.followed)
          );
    },
    PressedOpen: ($) => {
      const rows = loaded($.queries.sources);

      const source = rows.find((row) => row.id === $.model.focused) ?? rows[0];

      return source === undefined
        ? $.model
        : $.run(
            AppNavigation.Source.push({ params: { id: source.id } }).pipe(
              Command.asNoop
            )
          );
    },
    ClickedToggle: ($, { id }) => {
      const source = loaded($.queries.sources).find((row) => row.id === id);

      return source === undefined
        ? $.model
        : $.evolve({ focused: id, notice: null }).run(
            follow(source, !source.followed)
          );
    },
    ScrolledToFocus: ($) => $.model,
    // A Source just followed has no Issues yet; its Connection syncs now.
    Followed: ($, { source }) => {
      const now = loaded($.queries.sources).find((row) => row.id === source.id);

      return now?.followed === true
        ? $.run(
            SyncConnection.make({ params: { id: now.connectionId } }).pipe(
              Command.match({
                onSuccess: () => Message.ScrolledToFocus(),
                onFailure: () => Message.ScrolledToFocus(),
              })
            )
          )
        : $.model;
    },
    FailedFollow: ($, { name }) =>
      $.evolve({
        notice: `Changing whether you follow ${name} failed. Try again.`,
      }),
  },
  head: () => [Head.title("Sources")],
  subscriptions: ({ props }) =>
    props.active
      ? [
          HtmlSubscription.keySequences([
            { key: "j", message: Message.PressedNext() },
            { key: "ArrowDown", message: Message.PressedNext() },
            { key: "k", message: Message.PressedPrevious() },
            { key: "ArrowUp", message: Message.PressedPrevious() },
            { key: " ", message: Message.PressedToggle() },
            { key: "Enter", message: Message.PressedOpen() },
          ]),
        ]
      : [],
  view: (h, model) => {
    const sources = loaded(h.queries.sources);
    const groups = byConnection(loaded(h.queries.connections), sources);
    const focused = model.focused ?? sources[0]?.id ?? null;
    const followedCount = sources.filter((source) => source.followed).length;

    const body = AsyncResult.match(h.queries.sources, {
      onInitial: () => h.p.class("muted view-note").children("Loading…"),
      onFailure: () =>
        h.p
          .class("alert view-note")
          .attr("role", "alert")
          .children("Couldn’t load your Sources. Reload to try again."),
      onSuccess: () =>
        groups.length === 0
          ? h.div
              .class("empty")
              .children(
                h.h2.class("empty-title").children("No Sources yet"),
                h.p
                  .class("muted")
                  .children(
                    "Sources come from your Connections, such as the teams of a Linear workspace or the repositories of a GitHub account. Connect one to start."
                  ),
                h.a
                  .class("button button-primary")
                  .attr("href", AppRoute.Connections.href({}))
                  .children("Go to Connections")
              )
          : groups.map(({ connection, sources: own }) =>
              h.section
                .key(connection.id)
                .class("page-section")
                .attr("aria-labelledby", `sources-${connection.id}`)
                .children(
                  h.h2
                    .class("page-section-title")
                    .attr("id", `sources-${connection.id}`)
                    .children(connectionLabel(connection)),
                  h.ul.class("source-list follow-list").children(
                    own.map((source) => {
                      const row = h.li
                        .key(source.id)
                        .class("follow-row")
                        .attr(
                          "data-focused",
                          source.id === focused ? "true" : undefined
                        )
                        .children(
                          h.button
                            .class("follow-switch")
                            .attrs({
                              type: "button",
                              role: "switch",
                              "aria-checked": `${source.followed}`,
                              "aria-label": `Follow ${source.name}`,
                            })
                            .on(
                              "click",
                              Message.ClickedToggle({ id: source.id })
                            )
                            .children(
                              h.span
                                .class("follow-switch-track")
                                .attr("aria-hidden", "true")
                            ),
                          h.a
                            .class("follow-name")
                            .attr(
                              "href",
                              AppRoute.Source.href({
                                params: { id: source.id },
                              })
                            )
                            .children(
                              h.span.children(source.name),
                              sourceKey(source) === undefined
                                ? null
                                : h.span
                                    .class("issue-key")
                                    .children(sourceKey(source))
                            ),
                          h.span
                            .class("source-count")
                            .children(source.followed ? "Followed" : "")
                        );

                      return source.id === focused
                        ? row.ref(FocusedSource)
                        : row;
                    })
                  )
                )
            ),
    });

    return h.main
      .class("view view-narrow sources-page")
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
                  .children("Sources"),
                AsyncResult.isSuccess(h.queries.sources)
                  ? h.span
                      .class("view-count")
                      .children(`${followedCount} followed`)
                  : null
              )
          ),
        h.p
          .class("view-lede")
          .children(
            "Follow a Source to see all of its open Issues, not only yours. Its unassigned Issues show in Unassigned. Nothing changes in the Provider."
          ),
        h.p
          .class("muted view-note sources-keys")
          .children(
            Keycaps(h, ["j", "/", "k"], h.props.mod),
            " move, ",
            Keycaps(h, ["Space"], h.props.mod),
            " follows or unfollows, ",
            Keycaps(h, ["Enter"], h.props.mod),
            " opens the Source."
          ),
        // The live region stays mounted; only what is in it changes.
        h.div
          .class("live-region")
          .attr("role", "alert")
          .children(
            model.notice === null
              ? null
              : h.p.class("alert view-note").children(model.notice)
          ),
        body
      );
  },
});

export const SourcesPage = SourcesPageNoDeps.pipe(
  Component.provide(ListConnections.layer),
  Component.provide(ListSources.layer),
  Component.provide(FollowSource.layer),
  Component.provide(SyncConnection.layer)
);
