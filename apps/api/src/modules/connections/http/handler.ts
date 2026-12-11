import type { ConnectErrorCode } from "@padukan/api";
import { Api, connectStateCookie, CurrentUser } from "@padukan/api";
import { Effect, Option } from "effect";
import type { Cookies } from "effect/http";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import * as Connect from "../connect";
import * as Store from "../store";

const connectStateCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "lax",
  path: "/connections",
} as const satisfies NonNullable<Cookies.Cookie["options"]>;

/** The web app reads `connected` or `connectError` and says what happened. */
const backToConnections = (query: Record<string, string>) =>
  HttpServerResponse.redirect(
    `/connections?${new URLSearchParams(query).toString()}`
  );

const redirectWithError = (code: ConnectErrorCode) =>
  Effect.succeed(backToConnections({ connectError: code }));

export const layer = HttpApiBuilder.group(
  Api,
  "connections",
  Effect.fnUntraced(function* (handlers) {
    const connect = yield* Connect.Connect;
    const store = yield* Store.Store;

    return handlers.handleAll({
      authorize: Effect.fn("api.connections.authorize")(function* ({ params }) {
        const started = yield* connect.start({ provider: params.provider });
        yield* HttpApiBuilder.securitySetCookie(
          connectStateCookie,
          started.connectStateCookie,
          connectStateCookieOptions
        );

        return HttpServerResponse.redirect(started.authorizationUrl);
      }),
      install: Effect.fn("api.connections.install")(function* ({ params }) {
        const url = yield* connect.installUrl({ provider: params.provider });

        return HttpServerResponse.redirect(
          Option.match(url, {
            onNone: () => `/connections/${params.provider}/authorize`,
            onSome: (found) => found.href,
          })
        );
      }),
      callback: Effect.fn("api.connections.callback")(
        function* ({ params, query }) {
          const { user } = yield* CurrentUser;
          yield* HttpApiBuilder.securitySetCookie(connectStateCookie, "", {
            ...connectStateCookieOptions,
            maxAge: 0,
          });

          const { connectionId } = yield* connect.finish({
            ...query,
            userId: user.id,
            provider: params.provider,
            connectStateCookie:
              yield* HttpApiBuilder.securityDecode(connectStateCookie),
          });

          return backToConnections({ connected: connectionId });
        },
        (E) =>
          E.pipe(
            Effect.catchTags({
              ConnectFailed: ({ code }) => redirectWithError(code),
              // Install the app on an account first. Its Setup URL comes
              // back to `authorize`, which finishes connecting.
              NeedsInstall: ({ url }) =>
                Effect.succeed(HttpServerResponse.redirect(url)),
            })
          )
      ),
      list: Effect.fn("api.connections.list")(function* () {
        const { user } = yield* CurrentUser;

        return yield* store.list({ userId: user.id });
      }),
      rename: Effect.fn("api.connections.rename")(function* ({
        params,
        payload,
      }) {
        const { user } = yield* CurrentUser;
        yield* store.rename({
          userId: user.id,
          id: params.id,
          label: payload.label,
        });

        return yield* store.find({ userId: user.id, id: params.id });
      }),
      disconnect: Effect.fn("api.connections.disconnect")(function* ({
        params,
      }) {
        const { user } = yield* CurrentUser;
        yield* store.remove({ userId: user.id, id: params.id });
      }),
    });
  })
);
