import { Api, CurrentUser } from "@padukan/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import * as Store from "../store";
import * as Sync from "../sync";

export const layer = HttpApiBuilder.group(
  Api,
  "issues",
  Effect.fnUntraced(function* (handlers) {
    const store = yield* Store.Store;
    const sync = yield* Sync.Sync;

    return handlers.handleAll({
      mine: Effect.fn("api.issues.mine")(function* () {
        const { user } = yield* CurrentUser;

        return yield* store.mine({ userId: user.id });
      }),
      sync: Effect.fn("api.issues.sync")(function* ({ params }) {
        const { user } = yield* CurrentUser;

        return yield* sync.sync({ userId: user.id, connectionId: params.id });
      }),
    });
  })
);
