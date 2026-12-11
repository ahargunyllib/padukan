import { Api, CurrentUser } from "@padukan/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import * as Store from "../store";

export const layer = HttpApiBuilder.group(
  Api,
  "savedViews",
  Effect.fnUntraced(function* (handlers) {
    const store = yield* Store.Store;

    return handlers.handleAll({
      list: Effect.fn("api.savedViews.list")(function* () {
        const { user } = yield* CurrentUser;

        return yield* store.list({ userId: user.id });
      }),
      create: Effect.fn("api.savedViews.create")(function* ({ payload }) {
        const { user } = yield* CurrentUser;

        return yield* store.create({ userId: user.id, view: payload });
      }),
      delete: Effect.fn("api.savedViews.delete")(function* ({ params }) {
        const { user } = yield* CurrentUser;

        yield* store.delete({ userId: user.id, id: params.id });
      }),
    });
  })
);
