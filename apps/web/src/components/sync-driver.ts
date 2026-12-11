import type { Connection } from "@padukan/domain";
import { ConnectionId } from "@padukan/domain";
import { Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";

import { ListConnections } from "#api/queries/list-connections";
import { SyncConnection } from "#api/sync-connection";

/** How often a visible window asks for changes. */
export const POLL_EVERY = "60 seconds";

export const SyncDriverMessage = UiSchema.TaggedEnum({
  LoadedConnections: {},
  ChangedVisibility: { visible: Schema.Boolean },
  RequestedSync: {},
  Synced: {},
  FailedSync: {},
});

const Message = SyncDriverMessage;

const SyncDriverModel = Schema.Struct({
  started: Schema.Boolean,
  visible: Schema.Boolean,
  queue: Schema.Array(ConnectionId),
  running: Schema.Boolean,
  /** Whether a Connection failed in the round now running. */
  roundFailed: Schema.Boolean,
  /** Whether the last finished round had a failure. Shown until one doesn't. */
  failed: Schema.Boolean,
});

type SyncDriverModel = typeof SyncDriverModel.Type;

const syncOne = (id: ConnectionId) =>
  SyncConnection.make({ params: { id } }).pipe(
    Command.match({
      onSuccess: () => Message.Synced(),
      onFailure: () => Message.FailedSync(),
    })
  );

interface SyncRound {
  readonly model: SyncDriverModel;
  readonly first: ConnectionId | null;
}

const FAILED_TEXT = "Some Connections didn’t sync";

/** Queues every active Connection, unless a round is already running. */
const startRound = (
  model: SyncDriverModel,
  connections: AsyncResult.AsyncResult<readonly Connection[], unknown>
): SyncRound => {
  if (model.running || !model.visible || !AsyncResult.isSuccess(connections)) {
    return { model, first: null };
  }

  const [first, ...rest] = connections.value
    .filter((connection) => connection.status === "active")
    .map((connection) => connection.id);

  return first === undefined
    ? { model: { ...model, started: true }, first: null }
    : {
        model: {
          ...model,
          started: true,
          running: true,
          queue: rest,
          roundFailed: false,
        },
        first,
      };
};

/**
 * Keeps Issues fresh: syncs every Connection when the app opens, when the
 * window gains focus, and every 60 s while it is visible. Connections sync
 * one after another, which spaces the requests out. The Worker skips a
 * Connection synced under 30 s ago, so extra triggers cost little.
 */
export const SyncDriverNoDeps = Html.component({
  name: "SyncDriver",
  model: SyncDriverModel,
  message: SyncDriverMessage,
  queries: {
    connections: {
      query: ListConnections,
      args: () => ({}),
      onChange: (result) =>
        AsyncResult.isSuccess(result) ? Message.LoadedConnections() : undefined,
    },
  },
}).make({
  init: () => ({
    started: false,
    visible: true,
    queue: [],
    running: false,
    roundFailed: false,
    failed: false,
  }),
  update: {
    // Only the first load starts a round; later refetches don't.
    LoadedConnections: ($) => {
      if ($.model.started) {
        return $.model;
      }

      const round = startRound($.model, $.queries.connections);

      return round.first === null
        ? $.set(round.model)
        : $.set(round.model).run(syncOne(round.first));
    },
    RequestedSync: ($) => {
      const round = startRound($.model, $.queries.connections);

      return round.first === null
        ? $.set(round.model)
        : $.set(round.model).run(syncOne(round.first));
    },
    ChangedVisibility: ($, { visible }) => $.evolve({ visible }),
    Synced: ($) => {
      const [next, ...rest] = $.model.queue;

      return next === undefined
        ? $.evolve({
            running: false,
            queue: [],
            failed: $.model.roundFailed,
          })
        : $.evolve({ queue: rest }).run(syncOne(next));
    },
    FailedSync: ($) => {
      const [next, ...rest] = $.model.queue;

      return next === undefined
        ? $.evolve({
            running: false,
            queue: [],
            roundFailed: true,
            failed: true,
          })
        : $.evolve({ queue: rest, roundFailed: true }).run(syncOne(next));
    },
  },
  subscriptions: ({ model }) => [
    HtmlSubscription.onVisibility((visible) =>
      Message.ChangedVisibility({ visible })
    ),
    HtmlSubscription.onWindow("focus", Message.RequestedSync()),
    ...(model.visible
      ? [
          Subscription.make(
            "poll",
            Stream.tick(POLL_EVERY).pipe(
              Stream.drop(1),
              Stream.map(() => Message.RequestedSync())
            )
          ),
        ]
      : []),
  ],
  // A routine sync runs every minute, so "Syncing…" is shown, not
  // announced. Only a failure is announced, once: it stays until a round
  // succeeds, so the alert's text doesn't change with every poll.
  view: (h, model) =>
    h.span
      .class("sync-status")
      .children(
        model.running && !model.failed ? "Syncing…" : null,
        h.span.attr("role", "alert").children(model.failed ? FAILED_TEXT : "")
      ),
});

export const SyncDriver = SyncDriverNoDeps.pipe(
  Component.provide(ListConnections.layer),
  Component.provide(SyncConnection.layer)
);
