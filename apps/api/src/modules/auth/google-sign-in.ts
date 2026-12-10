import type { Email } from "@padukan/domain";
import type { Redacted } from "effect";
import { Context, Effect, Layer } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { Base64Url } from "effect/encoding";

import type { GoogleEmailNotVerified, InvalidIdToken } from "./errors";
import { GoogleDenied, InvalidCode, InvalidOAuthState } from "./errors";
import * as Google from "./google";
import * as OAuthState from "./oauth-state";

export interface GoogleIdentity {
  readonly subject: string;
  readonly email: Email;
  readonly name: string;
}

export interface GoogleSignInShape {
  readonly start: (input: { readonly returnTo: string }) => Effect.Effect<{
    readonly authorizationUrl: URL;
    readonly oauthStateCookie: string;
  }>;
  readonly finish: (input: {
    readonly code?: string;
    readonly state?: string;
    readonly error?: string;
    readonly oauthStateCookie?: Redacted.Redacted;
  }) => Effect.Effect<
    {
      readonly identity: GoogleIdentity;
      readonly returnTo: string;
    },
    | GoogleDenied
    | InvalidOAuthState
    | InvalidCode
    | InvalidIdToken
    | GoogleEmailNotVerified
  >;
}

export class GoogleSignIn extends Context.Service<
  GoogleSignIn,
  GoogleSignInShape
>()("@api/auth/google-sign-in") {}

export const make = Effect.gen(function* () {
  const google = yield* Google.Google;
  const oauthState = yield* OAuthState.OAuthState;
  const secureRandom = yield* SecureRandom.SecureRandom;
  const digest = yield* Digest.Digest;

  const randomToken = Effect.map(
    secureRandom.randomBytes(32),
    Base64Url.encode
  );

  const challengeOf = (verifier: string) =>
    Effect.map(
      digest.digest(Digest.sha256, new TextEncoder().encode(verifier)),
      Base64Url.encode
    );

  return GoogleSignIn.of({
    start: Effect.fn("google-sign-in.start")(function* ({ returnTo }) {
      const state = yield* randomToken;
      const nonce = yield* randomToken;
      const codeVerifier = yield* randomToken;
      const codeChallenge = yield* challengeOf(codeVerifier);

      const { url } = yield* google.authorizationUrl({
        state,
        codeChallenge,
        nonce,
      });

      const { sealedState } = yield* oauthState.sign({
        payload: { state, codeVerifier, nonce, returnTo },
      });

      return { authorizationUrl: url, oauthStateCookie: sealedState };
    }),
    finish: Effect.fn("google-sign-in.finish")(function* (input) {
      if (input.error !== undefined) {
        return yield* GoogleDenied.make({ reason: input.error });
      }

      if (input.oauthStateCookie === undefined) {
        return yield* InvalidOAuthState.make();
      }

      const sealed = yield* oauthState.verify({
        raw: input.oauthStateCookie,
      });

      if (input.state !== sealed.payload.state) {
        return yield* InvalidOAuthState.make();
      }

      if (input.code === undefined) {
        return yield* InvalidCode.make();
      }

      const { idToken } = yield* google.exchangeCode({
        code: input.code,
        codeVerifier: sealed.payload.codeVerifier,
      });

      const identity = yield* google.readIdToken({
        idToken,
        nonce: sealed.payload.nonce,
      });

      return { identity, returnTo: sealed.payload.returnTo };
    }),
  });
});

export const layer = Layer.effect(GoogleSignIn, make);
