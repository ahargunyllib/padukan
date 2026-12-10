import { Context, Effect, Layer, Redacted, Result, Schema } from "effect";
import { Base64Url } from "effect/encoding";

export class InvalidSignature extends Schema.TaggedError<InvalidSignature>()(
  "InvalidSignature",
  {}
) {}

export interface SignerShape {
  readonly sign: (input: {
    readonly value: string;
  }) => Effect.Effect<{ readonly signed: string }>;
  readonly unsign: (input: {
    readonly signed: string;
  }) => Effect.Effect<{ readonly value: string }, InvalidSignature>;
}

export class Signer extends Context.Service<Signer, SignerShape>()(
  "@api/auth/signer"
) {}

export interface SignerOptions {
  readonly secret: Redacted.Redacted;
}

export const make = (options: SignerOptions) =>
  Effect.gen(function* () {
    const encoder = new TextEncoder();

    const key = yield* Effect.promise(
      async () =>
        await crypto.subtle.importKey(
          "raw",
          encoder.encode(Redacted.value(options.secret)),
          { name: "HMAC", hash: "SHA-256" },
          false,
          ["sign", "verify"]
        )
    );

    return Signer.of({
      sign: Effect.fn("signer.sign")(
        function* (input) {
          const signature = yield* Effect.tryPromise(
            async () =>
              await crypto.subtle.sign("HMAC", key, encoder.encode(input.value))
          );

          const signed = `${input.value}.${Base64Url.encode(new Uint8Array(signature))}`;

          return { signed };
        },
        (E) => E.pipe(Effect.catchTags({ UnknownError: (e) => Effect.die(e) }))
      ),
      unsign: Effect.fn("signer.unsign")(
        function* (input) {
          const dot = input.signed.lastIndexOf(".");

          if (dot <= 0) {
            return yield* InvalidSignature.make();
          }

          const signature = Base64Url.decode(input.signed.slice(dot + 1));

          if (Result.isFailure(signature)) {
            return yield* InvalidSignature.make();
          }

          const value = input.signed.slice(0, dot);

          const valid = yield* Effect.tryPromise(
            async () =>
              await crypto.subtle.verify(
                "HMAC",
                key,
                new Uint8Array(signature.success),
                encoder.encode(value)
              )
          );

          if (!valid) {
            return yield* InvalidSignature.make();
          }

          return { value };
        },
        (E) => E.pipe(Effect.catchTags({ UnknownError: (e) => Effect.die(e) }))
      ),
    });
  });

export const layerWithOptions = (options: SignerOptions) =>
  Layer.effect(Signer, make(options));
