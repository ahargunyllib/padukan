import { Timestamp } from "@padukan/domain";
import {
  Config,
  Context,
  DateTime,
  Duration,
  Effect,
  Layer,
  Redacted,
  Result,
  Schema,
} from "effect";
import { Base64Url } from "effect/encoding";

import { InvalidOAuthState } from "./errors";
import * as Signer from "./signer";

const OAuthStatePayload = Schema.Struct({
  state: Schema.String,
  codeVerifier: Schema.String,
  nonce: Schema.String,
  returnTo: Schema.String,
  expiresAt: Timestamp,
});

export type OAuthStatePayload = typeof OAuthStatePayload.Type;

const OAuthStatePayloadJson = Schema.fromJsonString(OAuthStatePayload);

export interface OAuthStateShape {
  readonly sign: (input: {
    readonly payload: Omit<OAuthStatePayload, "expiresAt">;
  }) => Effect.Effect<{ readonly sealedState: string }>;
  readonly verify: (input: {
    readonly raw: Redacted.Redacted;
  }) => Effect.Effect<
    { readonly payload: OAuthStatePayload },
    InvalidOAuthState
  >;
}

export class OAuthState extends Context.Service<OAuthState, OAuthStateShape>()(
  "@api/auth/oauth-state"
) {}

export interface OAuthStateOptions {
  readonly signingKey: Redacted.Redacted;
  readonly ttl: Duration.Duration;
}

export const make = (options: OAuthStateOptions) =>
  Effect.gen(function* () {
    const { ttl } = options;

    const signer = yield* Signer.Signer;

    return OAuthState.of({
      sign: Effect.fn("oauth-state.sign")(
        function* (input) {
          const now = yield* DateTime.now;

          const json = yield* Schema.encodeEffect(OAuthStatePayloadJson)({
            ...input.payload,
            expiresAt: DateTime.addDuration(now, ttl),
          });

          const { signed } = yield* signer.sign({
            value: Base64Url.encode(json),
          });

          return { sealedState: signed };
        },
        (E) => E.pipe(Effect.catchTags({ SchemaError: (e) => Effect.die(e) }))
      ),
      verify: Effect.fn("oauth-state.verify")(
        function* (input) {
          const { value: body } = yield* signer.unsign({
            signed: Redacted.value(input.raw),
          });

          const json = Base64Url.decodeString(body);

          if (Result.isFailure(json)) {
            return yield* InvalidOAuthState.make();
          }

          const payload = yield* Schema.decodeEffect(OAuthStatePayloadJson)(
            json.success
          );

          if (
            DateTime.isGreaterThanOrEqualTo(
              yield* DateTime.now,
              payload.expiresAt
            )
          ) {
            return yield* InvalidOAuthState.make();
          }

          return { payload };
        },
        (E) =>
          E.pipe(
            Effect.catchTags({
              SchemaError: () => InvalidOAuthState.make(),
              InvalidSignature: () => InvalidOAuthState.make(),
            })
          )
      ),
    });
  });

export const layerWithOptions = (options: OAuthStateOptions) =>
  Layer.effect(OAuthState, make(options)).pipe(
    Layer.provide(Signer.layerWithOptions({ secret: options.signingKey }))
  );

export const config: Config.Config<OAuthStateOptions> = Config.all({
  signingKey: Config.Redacted("OAUTH_STATE_SIGNING_KEY"),
  ttl: Config.Duration("OAUTH_STATE_TTL").pipe(
    Config.withDefault(Duration.minutes(10))
  ),
});
