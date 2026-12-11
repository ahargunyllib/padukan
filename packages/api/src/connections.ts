import {
  ConnectableProviderId,
  Connection,
  ConnectionId,
  ConnectionLabel,
  ConnectionNotFound,
} from "@padukan/domain";
import { Schema } from "effect";
import { HttpStatus } from "effect/http";
import { HttpApiSecurity } from "effect/http-api";
import * as HttpApiEndpoint from "effect/http-api/HttpApiEndpoint";
import * as HttpApiGroup from "effect/http-api/HttpApiGroup";
import * as HttpApiSchema from "effect/http-api/HttpApiSchema";

import { RequireAuth } from "./auth";

/** Holds the signed OAuth state while the User is away at the Provider. */
export const connectStateCookie = HttpApiSecurity.apiKey({
  in: "cookie",
  key: "connect_state",
});

/** Why connecting failed. The web app reads it from `?connectError=`. */
export const ConnectErrorCode = Schema.Literals([
  "access_denied",
  "state_mismatch",
  "invalid_code",
  "provider_unavailable",
  // The grant reached no account, such as a GitHub App installed nowhere.
  "no_account",
]);

export type ConnectErrorCode = typeof ConnectErrorCode.Type;

/**
 * The browser visits `authorize` and `callback` directly, so they live
 * outside `/api`. The JSON endpoints live under `/api/connections`.
 */
export class ConnectionsApiGroup extends HttpApiGroup.make("connections")
  .add(
    HttpApiEndpoint.get("authorize", "/connections/:provider/authorize", {
      params: { provider: ConnectableProviderId },
      success: HttpApiSchema.Empty(HttpStatus.fromLiteral("Found")),
    }).middleware(RequireAuth)
  )
  .add(
    // Opens the Provider's page for installing its app on another account.
    // A Provider without one connects instead.
    HttpApiEndpoint.get("install", "/connections/:provider/install", {
      params: { provider: ConnectableProviderId },
      success: HttpApiSchema.Empty(HttpStatus.fromLiteral("Found")),
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.get("callback", "/connections/:provider/callback", {
      params: { provider: ConnectableProviderId },
      query: Schema.Struct({
        code: Schema.NonEmptyString.pipe(Schema.optionalKey),
        state: Schema.NonEmptyString.pipe(Schema.optionalKey),
        error: Schema.NonEmptyString.pipe(Schema.optionalKey),
      }),
      success: HttpApiSchema.Empty(HttpStatus.fromLiteral("Found")),
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.get("list", "/api/connections", {
      success: Schema.Array(Connection),
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.patch("rename", "/api/connections/:id", {
      params: { id: ConnectionId },
      payload: Schema.Struct({ label: ConnectionLabel }),
      success: Connection,
      error: ConnectionNotFound,
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.delete("disconnect", "/api/connections/:id", {
      params: { id: ConnectionId },
      success: HttpApiSchema.NoContent,
      error: ConnectionNotFound,
    }).middleware(RequireAuth)
  ) {}
