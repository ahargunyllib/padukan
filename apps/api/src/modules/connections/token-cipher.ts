import { Config, Context, Effect, Layer, Redacted, Result } from "effect";
import { Aead, SecureRandom } from "effect/crypto";
import { Base64, Base64Url } from "effect/encoding";

/**
 * Encrypts Provider tokens for the `credential` table with AES-256-GCM.
 *
 * A sealed value is `v1.<nonce>.<ciphertext>`. The version names the key, so
 * a later key can be added without re-encrypting every row at once. The
 * Credential id is the additional data, so a sealed token copied into another
 * row does not open.
 */
export interface TokenCipherShape {
  readonly seal: (input: {
    readonly credentialId: string;
    readonly token: Redacted.Redacted;
  }) => Effect.Effect<string>;
  readonly open: (input: {
    readonly credentialId: string;
    readonly sealed: string;
  }) => Effect.Effect<Redacted.Redacted>;
}

export class TokenCipher extends Context.Service<
  TokenCipher,
  TokenCipherShape
>()("@api/connections/token-cipher") {}

const VERSION = "v1";

const NONCE_BYTES = 12;

export interface TokenCipherOptions {
  /** 32 bytes, base64. */
  readonly key: Redacted.Redacted;
}

export const make = (options: TokenCipherOptions) =>
  Effect.gen(function* () {
    const aead = yield* Aead.Aead;
    const random = yield* SecureRandom.SecureRandom;
    const bytes = Base64.decode(Redacted.value(options.key));

    if (Result.isFailure(bytes)) {
      return yield* Effect.die(new Error("TOKEN_ENCRYPTION_KEY is not base64"));
    }

    const key = yield* Aead.key(Aead.aes256Gcm, bytes.success).pipe(
      Effect.orDie
    );

    const encoder = new TextEncoder();

    return TokenCipher.of({
      seal: Effect.fn("token-cipher.seal")(function* ({ credentialId, token }) {
        const nonce = yield* random.randomBytes(NONCE_BYTES);

        const ciphertext = yield* aead.encrypt(
          key,
          encoder.encode(Redacted.value(token)),
          { nonce, aad: encoder.encode(credentialId) }
        );

        return `${VERSION}.${Base64Url.encode(nonce)}.${Base64Url.encode(ciphertext)}`;
      }, Effect.orDie),
      open: Effect.fn("token-cipher.open")(function* ({
        credentialId,
        sealed,
      }) {
        const [version, nonce, ciphertext] = sealed.split(".");
        const nonceBytes = Base64Url.decode(nonce ?? "");
        const cipherBytes = Base64Url.decode(ciphertext ?? "");

        if (
          version !== VERSION ||
          Result.isFailure(nonceBytes) ||
          Result.isFailure(cipherBytes)
        ) {
          return yield* Effect.die(new Error("Unreadable sealed token"));
        }

        const plain = yield* aead.decrypt(key, cipherBytes.success, {
          nonce: nonceBytes.success,
          aad: encoder.encode(credentialId),
        });

        return Redacted.make(new TextDecoder().decode(plain));
      }, Effect.orDie),
    });
  });

export const layerWithOptions = (options: TokenCipherOptions) =>
  Layer.effect(TokenCipher, make(options)).pipe(
    Layer.provide(Aead.layerWebCrypto)
  );

export const config: Config.Config<TokenCipherOptions> = Config.all({
  key: Config.Redacted("TOKEN_ENCRYPTION_KEY"),
});
