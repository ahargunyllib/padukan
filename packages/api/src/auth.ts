import type { SessionToken } from "@padukan/domain";
import { Session, User } from "@padukan/domain";
import { Context, Schema } from "effect";
import { HttpStatus } from "effect/http";
import { HttpApiMiddleware, HttpApiSecurity } from "effect/http-api";
import * as HttpApiEndpoint from "effect/http-api/HttpApiEndpoint";
import * as HttpApiGroup from "effect/http-api/HttpApiGroup";
import * as HttpApiSchema from "effect/http-api/HttpApiSchema";

export class CurrentUser extends Context.Service<
  CurrentUser,
  {
    readonly user: User;
    readonly session: Session;
    readonly token: SessionToken;
  }
>()("api/auth/currentUser") {}

export class Unauthorized extends Schema.TaggedError<Unauthorized>()(
  "Unauthorized",
  {},
  { httpApiStatus: HttpStatus.fromLiteral("Unauthorized") }
) {}

export const sessionTokenCookie = HttpApiSecurity.apiKey({
  in: "cookie",
  key: "session_token",
});

export const oauthStateCookie = HttpApiSecurity.apiKey({
  in: "cookie",
  key: "oauth_state",
});

export const SignInErrorCode = Schema.Literals([
  "access_denied",
  "state_mismatch",
  "invalid_code",
  "email_not_verified",
  "email_taken",
  "not_allowlisted",
]);

export type SignInErrorCode = typeof SignInErrorCode.Type;

export class RequireAuth extends HttpApiMiddleware.Service<
  RequireAuth,
  {
    provides: CurrentUser;
    requires: never;
  }
>()("api/auth/requireAuth", {
  requiredForClient: true,
  security: {
    sessionTokenCookie,
  },
  error: Unauthorized,
}) {}

export class AuthApiGroup extends HttpApiGroup.make("auth")
  .add(
    HttpApiEndpoint.get("signInWithGoogle", "/google", {
      query: Schema.Struct({
        returnTo: Schema.NonEmptyString.pipe(Schema.optionalKey),
      }),
      success: HttpApiSchema.Empty(HttpStatus.fromLiteral("Found")),
    })
  )
  .add(
    HttpApiEndpoint.get("signInWithGoogleCallback", "/google/callback", {
      query: Schema.Struct({
        code: Schema.NonEmptyString.pipe(Schema.optionalKey),
        state: Schema.NonEmptyString.pipe(Schema.optionalKey),
        error: Schema.NonEmptyString.pipe(Schema.optionalKey),
      }),
      success: HttpApiSchema.Empty(HttpStatus.fromLiteral("Found")),
    })
  )
  .add(
    HttpApiEndpoint.get("getSession", "/session", {
      success: Schema.Struct({
        user: User,
        session: Session,
      }),
      error: [],
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.post("signOut", "/sign-out", {
      success: HttpApiSchema.NoContent,
      error: [],
    }).middleware(RequireAuth)
  )
  .prefix("/auth") {}
