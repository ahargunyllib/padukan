import type { AccessTokenSecret as AccessTokenSecretType } from "@padukan/domain";
import { AccessTokenSecret } from "@padukan/domain";
import { Effect, Layer, Option, Redacted } from "effect";
import { McpProtocol, McpServer } from "effect/ai";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import * as AccessTokens from "../access-tokens/access-tokens";
import * as Allowlist from "../auth/allowlist";
import { handlers, McpUser, PadukanToolkit } from "./tools";

/** Where MCP clients connect. The Worker runs first for this path. */
export const MCP_PATH = "/mcp";

const instructions = `Padukan is one inbox for the User's Issues across Linear and GitHub. Each Issue lives in a Source (a Linear team or a GitHub repository) inside a Connection (one account in a Provider). The Provider owns the truth: changing a Status or adding a Comment writes to the Provider first.

Start with list_issues (view "mine") for what the User has to do, and get_day_plan for what they planned for a date. Lists read Padukan's copy; call sync_connection first when fresh data matters. Ids are Padukan's UUIDs, not keys such as ENG-142.`;

/** The secret in `Authorization: Bearer <secret>`, if there is one. */
const bearer = (
  header: string | undefined
): Option.Option<AccessTokenSecretType> => {
  const secret = /^Bearer\s+(?<secret>\S+)\s*$/iu.exec(header ?? "")?.groups
    ?.secret;

  return secret === undefined
    ? Option.none()
    : Option.some(AccessTokenSecret.make(Redacted.make(secret)));
};

/** Tells the client to send an Access Token. Says nothing about why. */
const unauthorized = HttpServerResponse.jsonUnsafe(
  {
    error: "unauthorized",
    message:
      "Send a Padukan Access Token as `Authorization: Bearer <token>`. Create one on the MCP page in Padukan.",
  },
  {
    status: 401,
    headers: { "www-authenticate": 'Bearer realm="padukan"' },
  }
);

/**
 * Checks the request's Access Token and gives the tools the User it belongs
 * to. Like a Session, it also checks the Allowlist, so removing an email
 * locks out that User's Access Tokens.
 */
const Authenticate = HttpRouter.middleware<{ provides: McpUser }>()(
  Effect.gen(function* () {
    const accessTokens = yield* AccessTokens.AccessTokens;
    const allowlist = yield* Allowlist.Allowlist;

    return (httpEffect) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const secret = bearer(request.headers.authorization);

        if (Option.isNone(secret)) {
          return unauthorized;
        }

        const user = yield* accessTokens.verify({ secret: secret.value }).pipe(
          Effect.tap((u) => allowlist.check({ email: u.email })),
          Effect.option
        );

        if (Option.isNone(user)) {
          return unauthorized;
        }

        return yield* Effect.provideService(httpEffect, McpUser, {
          user: user.value,
        });
      });
  })
);

/**
 * Padukan's MCP server on `POST /mcp`. It speaks the sessionless 2026-07-28
 * revision only: each request runs on its own, so it works whichever
 * Worker isolate answers it. See ADR 0009.
 */
export const layer = McpServer.layerHttpRequestScoped({
  name: "Padukan",
  version: "1.0.0",
  path: MCP_PATH,
  protocols: [McpProtocol.v2026_07_28],
  instructions,
  registrations: McpServer.toolkit(PadukanToolkit).pipe(
    Layer.provide(handlers)
  ),
}).pipe(
  Layer.provide(Authenticate.layer),
  // Fails only for a sessionful protocol, and `protocols` holds none.
  Layer.orDie
);
