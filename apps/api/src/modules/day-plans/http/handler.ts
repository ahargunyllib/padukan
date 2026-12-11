import { Api, CurrentUser } from "@padukan/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import * as Store from "../store";

export const layer = HttpApiBuilder.group(
  Api,
  "dayPlans",
  Effect.fnUntraced(function* (handlers) {
    const store = yield* Store.Store;

    return handlers.handleAll({
      get: Effect.fn("api.dayPlans.get")(function* ({ params }) {
        const { user } = yield* CurrentUser;

        return yield* store.get({ userId: user.id, date: params.date });
      }),
      set: Effect.fn("api.dayPlans.set")(function* ({ params, payload }) {
        const { user } = yield* CurrentUser;

        return yield* store.set({
          userId: user.id,
          date: params.date,
          issueIds: payload.issueIds,
        });
      }),
      add: Effect.fn("api.dayPlans.add")(function* ({ params, payload }) {
        const { user } = yield* CurrentUser;

        return yield* store.add({
          userId: user.id,
          date: params.date,
          issueIds: payload.issueIds,
        });
      }),
      remind: Effect.fn("api.dayPlans.remind")(function* ({ params, payload }) {
        const { user } = yield* CurrentUser;

        return yield* store.remind({
          userId: user.id,
          date: params.date,
          issueIds: payload.issueIds,
          until: payload.until,
        });
      }),
    });
  })
);
