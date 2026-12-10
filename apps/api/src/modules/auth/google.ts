import { Email } from "@padukan/domain";
import {
  Config,
  Context,
  DateTime,
  Effect,
  Layer,
  Redacted,
  Result,
  Schema,
} from "effect";
import { Base64Url } from "effect/encoding";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

import { GoogleEmailNotVerified, InvalidCode, InvalidIdToken } from "./errors";

const AUTHORIZATION_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"] as const;
const SCOPES = ["openid", "email", "profile"] as const;

const TokenResponse = Schema.Struct({ id_token: Schema.String });

const IdTokenClaims = Schema.Struct({
  iss: Schema.Literals(ISSUERS),
  aud: Schema.String,
  exp: Schema.Finite,
  sub: Schema.NonEmptyString,
  nonce: Schema.String,
  email: Schema.String,
  email_verified: Schema.Union([Schema.Boolean, Schema.String]),
  name: Schema.String.pipe(Schema.optionalKey),
  picture: Schema.String.pipe(Schema.optionalKey),
});

export interface GoogleShape {
  readonly authorizationUrl: (input: {
    readonly state: string;
    readonly codeChallenge: string;
    readonly nonce: string;
  }) => Effect.Effect<{ url: URL }>;
  readonly exchangeCode: (input: {
    readonly code: string;
    readonly codeVerifier: string;
  }) => Effect.Effect<{ idToken: string }, InvalidCode>;
  readonly readIdToken: (input: {
    readonly idToken: string;
    readonly nonce: string;
  }) => Effect.Effect<
    {
      readonly email: Email;
      readonly name: string;
      readonly subject: string;
    },
    InvalidIdToken | GoogleEmailNotVerified
  >;
}

export class Google extends Context.Service<Google, GoogleShape>()(
  "@api/auth/google"
) {}

export interface GoogleOptions {
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted;
  readonly redirectUri: URL;
}

export const make = (options: GoogleOptions) =>
  Effect.gen(function* () {
    const { clientId, clientSecret, redirectUri } = options;

    const client = (yield* HttpClient.HttpClient).pipe(
      HttpClient.filterStatusOk
    );

    return Google.of({
      authorizationUrl: Effect.fn("google.authorizationUrl")(function* (input) {
        const url = new URL(AUTHORIZATION_ENDPOINT);

        url.search = new URLSearchParams({
          client_id: clientId,
          redirect_uri: redirectUri.toString(),
          response_type: "code",
          scope: SCOPES.join(" "),
          state: input.state,
          nonce: input.nonce,
          code_challenge: input.codeChallenge,
          code_challenge_method: "S256",
          prompt: "select_account",
        }).toString();

        return { url };
      }),
      exchangeCode: Effect.fn("google.exchangeCode")(
        function* (input) {
          const response = yield* client.execute(
            HttpClientRequest.post(TOKEN_ENDPOINT).pipe(
              HttpClientRequest.acceptJson,
              HttpClientRequest.bodyUrlParams({
                grant_type: "authorization_code",
                code: input.code,
                code_verifier: input.codeVerifier,
                client_id: clientId,
                client_secret: Redacted.value(clientSecret),
                redirect_uri: redirectUri.toString(),
              })
            )
          );

          const body =
            yield* HttpClientResponse.schemaBodyJson(TokenResponse)(response);

          return { idToken: body.id_token };
        },
        (E) =>
          E.pipe(
            Effect.catchReasons(
              "HttpClientError",
              {
                StatusCodeError: () => InvalidCode.make(),
              },
              (e) => Effect.die(e)
            ),
            Effect.catchTags({
              SchemaError: (e) => Effect.die(e),
            })
          )
      ),
      readIdToken: Effect.fn("google.readIdToken")(
        function* ({ idToken, nonce }) {
          const [, payload] = idToken.split(".");

          if (!payload) {
            return yield* InvalidIdToken.make();
          }

          const json = Base64Url.decodeString(payload);

          if (Result.isFailure(json)) {
            return yield* InvalidIdToken.make();
          }

          const claims = yield* Schema.decodeEffect(
            Schema.fromJsonString(IdTokenClaims)
          )(json.success);

          const now = DateTime.toEpochMillis(yield* DateTime.now);

          if (
            claims.aud !== clientId ||
            claims.nonce !== nonce ||
            now >= claims.exp * 1000
          ) {
            return yield* InvalidIdToken.make();
          }

          const email = Email.make(claims.email.toLowerCase());

          if (
            claims.email_verified !== true &&
            claims.email_verified !== "true"
          ) {
            return yield* GoogleEmailNotVerified.make({ email });
          }

          const name = claims.name ?? claims.email.split("@")[0];

          return {
            subject: claims.sub,
            email,
            name,
          };
        },
        (E) =>
          E.pipe(
            Effect.catchTags({
              SchemaError: () => InvalidIdToken.make(),
            })
          )
      ),
    });
  });

export const layerWithOptions = (options: GoogleOptions) =>
  Layer.effect(Google, make(options));

export const config: Config.Config<GoogleOptions> = Config.all({
  clientId: Config.NonEmptyString("GOOGLE_CLIENT_ID"),
  clientSecret: Config.Redacted("GOOGLE_CLIENT_SECRET"),
  redirectUri: Config.URL("GOOGLE_REDIRECT_URI"),
});
