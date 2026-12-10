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

const statusText = (model: SyncDriverModel) => {
  if (model.running) {
    return "Syncing…";
  }

  return model.failed ? "Some Connections didn't sync" : "";
};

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
          failed: false,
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
        ? $.evolve({ running: false, queue: [] })
        : $.evolve({ queue: rest }).run(syncOne(next));
    },
    FailedSync: ($) => {
      const [next, ...rest] = $.model.queue;

      return next === undefined
        ? $.evolve({ running: false, queue: [], failed: true })
        : $.evolve({ queue: rest, failed: true }).run(syncOne(next));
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
  view: (h, model) =>
    h.span
      .class("sync-status")
      .attr("role", "status")
      .children(statusText(model)),
});

export const SyncDriver = SyncDriverNoDeps.pipe(
  Component.provide(ListConnections.layer),
  Component.provide(SyncConnection.layer)
);
