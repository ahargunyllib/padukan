import { Api, CurrentUser } from "@padukan/api";
import { Effect, Redacted } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import * as AccessTokens from "../access-tokens";

export const layer = HttpApiBuilder.group(
  Api,
  "accessTokens",
  Effect.fnUntraced(function* (handlers) {
    const accessTokens = yield* AccessTokens.AccessTokens;

    return handlers.handleAll({
      list: Effect.fn("api.accessTokens.list")(function* () {
        const { user } = yield* CurrentUser;

        return yield* accessTokens.list({ userId: user.id });
      }),
      create: Effect.fn("api.accessTokens.create")(function* ({ payload }) {
        const { user } = yield* CurrentUser;

        const { accessToken, secret } = yield* accessTokens.create({
          userId: user.id,
          name: payload.name,
        });

        // The only place a secret leaves the Worker.
        return { accessToken, secret: Redacted.value(secret) };
      }),
      revoke: Effect.fn("api.accessTokens.revoke")(function* ({ params }) {
        const { user } = yield* CurrentUser;

        yield* accessTokens.revoke({ userId: user.id, id: params.id });
      }),
    });
  })
);
