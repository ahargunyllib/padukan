import {
  AccessToken,
  AccessTokenId,
  AccessTokenName,
  AccessTokenNotFound,
} from "@padukan/domain";
import { Schema } from "effect";
import * as HttpApiEndpoint from "effect/http-api/HttpApiEndpoint";
import * as HttpApiGroup from "effect/http-api/HttpApiGroup";
import * as HttpApiSchema from "effect/http-api/HttpApiSchema";

import { RequireAuth } from "./auth";

/**
 * A new Access Token and its secret. This is the only response that carries
 * the secret: Padukan keeps its hash, so it can't show it again.
 */
export const CreatedAccessToken = Schema.Struct({
  accessToken: AccessToken,
  secret: Schema.NonEmptyString,
});

export type CreatedAccessToken = typeof CreatedAccessToken.Type;

/** The User's Access Tokens, which MCP clients use to act as the User. */
export class AccessTokensApiGroup extends HttpApiGroup.make("accessTokens")
  .add(
    HttpApiEndpoint.get("list", "/api/access-tokens", {
      success: Schema.Array(AccessToken),
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.post("create", "/api/access-tokens", {
      payload: Schema.Struct({ name: AccessTokenName }),
      success: CreatedAccessToken,
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.delete("revoke", "/api/access-tokens/:id", {
      params: { id: AccessTokenId },
      success: HttpApiSchema.NoContent,
      error: AccessTokenNotFound,
    }).middleware(RequireAuth)
  ) {}
