import {
  InvalidSession,
  SessionToken,
  SignedSessionToken,
} from "@padukan/domain";
import { Config, Context, Effect, Layer, Redacted } from "effect";

import * as Signer from "../signer";

export interface SessionCookieShape {
  readonly sign: (input: {
    readonly sessionToken: SessionToken;
  }) => Effect.Effect<{ readonly signedSessionToken: SignedSessionToken }>;
  readonly verify: (input: {
    readonly raw: Redacted.Redacted;
  }) => Effect.Effect<SessionToken, InvalidSession>;
}

export class SessionCookie extends Context.Service<
  SessionCookie,
  SessionCookieShape
>()("@api/auth/http/session-cookie") {}

export interface SessionCookieOptions {
  readonly signingKey: Redacted.Redacted;
}

export const make = (_options: SessionCookieOptions) =>
  Effect.gen(function* () {
    const signer = yield* Signer.Signer;

    return SessionCookie.of({
      sign: Effect.fn("session-cookie.sign")(function* (input) {
        const { signed } = yield* signer.sign({
          value: Redacted.value(input.sessionToken),
        });

        const signedSessionToken = SignedSessionToken.make(signed);

        return { signedSessionToken };
      }),
      verify: Effect.fn("session-cookie.read")(
        function* (input) {
          const { value } = yield* signer.unsign({
            signed: Redacted.value(input.raw),
          });

          return SessionToken.make(Redacted.make(value));
        },
        (E) =>
          E.pipe(
            Effect.catchTags({ InvalidSignature: () => InvalidSession.make() })
          )
      ),
    });
  });

export const layerWithOptions = (options: SessionCookieOptions) =>
  Layer.effect(SessionCookie, make(options)).pipe(
    Layer.provide(Signer.layerWithOptions({ secret: options.signingKey }))
  );

export const config: Config.Config<SessionCookieOptions> = Config.all({
  signingKey: Config.Redacted("SESSION_SIGNING_KEY"),
});
