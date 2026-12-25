import { Api, CurrentUser } from "@padukan/api";
import { Effect, Option } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import * as Actions from "../actions";
import * as Store from "../store";
import * as Sync from "../sync";

export const layer = HttpApiBuilder.group(
  Api,
  "issues",
  Effect.fnUntraced(function* (handlers) {
    const store = yield* Store.Store;
    const sync = yield* Sync.Sync;
    const actions = yield* Actions.Actions;

    return handlers.handleAll({
      list: Effect.fn("api.issues.list")(function* ({ query }) {
        const { user } = yield* CurrentUser;

        return yield* store.list({
          userId: user.id,
          view: query.view,
          sourceId: Option.fromUndefinedOr(query.source),
          closed: query.closed === "true",
        });
      }),
      search: Effect.fn("api.issues.search")(function* ({ query }) {
        const { user } = yield* CurrentUser;

        return yield* store.search({ userId: user.id, text: query.q });
      }),
      markRead: Effect.fn("api.issues.markRead")(function* ({ payload }) {
        const { user } = yield* CurrentUser;

        yield* store.markRead({
          userId: user.id,
          ids: payload.issueIds,
          unread: payload.unread,
        });
      }),
      snooze: Effect.fn("api.issues.snooze")(function* ({ payload }) {
        const { user } = yield* CurrentUser;

        yield* store.snooze({
          userId: user.id,
          ids: payload.issueIds,
          snooze: payload.snooze,
        });
      }),
      sync: Effect.fn("api.issues.sync")(function* ({ params }) {
        const { user } = yield* CurrentUser;

        return yield* sync.sync({ userId: user.id, connectionId: params.id });
      }),
      sources: Effect.fn("api.issues.sources")(function* () {
        const { user } = yield* CurrentUser;

        return yield* store.listSources({ userId: user.id });
      }),
      followSource: Effect.fn("api.issues.followSource")(function* ({
        params,
        payload,
      }) {
        const { user } = yield* CurrentUser;

        return yield* store.follow({
          userId: user.id,
          id: params.id,
          followed: payload.followed,
        });
      }),
      statuses: Effect.fn("api.issues.statuses")(function* ({ params }) {
        const { user } = yield* CurrentUser;

        return yield* actions.statuses({ userId: user.id, id: params.id });
      }),
      detail: Effect.fn("api.issues.detail")(function* ({ params }) {
        const { user } = yield* CurrentUser;

        return yield* actions.detail({ userId: user.id, id: params.id });
      }),
      refresh: Effect.fn("api.issues.refresh")(function* ({ params }) {
        const { user } = yield* CurrentUser;

        return yield* actions.refresh({ userId: user.id, id: params.id });
      }),
      setStatus: Effect.fn("api.issues.setStatus")(function* ({
        params,
        payload,
      }) {
        const { user } = yield* CurrentUser;

        return yield* actions.setStatus({
          userId: user.id,
          id: params.id,
          status: payload.status,
        });
      }),
      setAssignee: Effect.fn("api.issues.setAssignee")(function* ({
        params,
        payload,
      }) {
        const { user } = yield* CurrentUser;

        return yield* actions.setAssignee({
          userId: user.id,
          id: params.id,
          assignee: payload.assignee,
        });
      }),
      addComment: Effect.fn("api.issues.addComment")(function* ({
        params,
        payload,
      }) {
        const { user } = yield* CurrentUser;

        return yield* actions.addComment({
          userId: user.id,
          id: params.id,
          body: payload.body,
        });
      }),
      create: Effect.fn("api.issues.create")(function* ({ payload }) {
        const { user } = yield* CurrentUser;

        return yield* actions.create({ userId: user.id, payload });
      }),
    });
  })
);
