import type { Device } from "@padukan/domain";
import {
  Config,
  Context,
  DateTime,
  Effect,
  Layer,
  Option,
  Redacted,
  Result,
  Schema,
} from "effect";
import {
  Aead,
  Kdf,
  KeyAgreement,
  KeyFormat,
  SecureRandom,
  Signature,
} from "effect/crypto";
import { Base64Url } from "effect/encoding";
import { HttpClient, HttpClientRequest } from "effect/http";

/**
 * Sends Web Push messages (RFC 8030) to Devices: each message encrypted for
 * its Device (RFC 8291) and signed for the push service with the server's
 * VAPID key (RFC 8292). Every step is WebCrypto, so it costs little CPU.
 */
export interface WebPushShape {
  /** The VAPID public key, base64url. None: the server can't push. */
  readonly publicKey: Option.Option<string>;
  /**
   * Sends one message. `gone` means the push service no longer knows the
   * Device, so it should be forgotten.
   */
  readonly send: (
    device: Device,
    message: PushMessage
  ) => Effect.Effect<"sent" | "gone", PushFailed>;
}

export class WebPush extends Context.Service<WebPush, WebPushShape>()(
  "@api/notifications/web-push"
) {}

/** What a Device shows. The service worker reads it as JSON. */
export interface PushMessage {
  readonly title: string;
  readonly body: string;
  /** The page a tap opens, on Padukan's origin. */
  readonly url: string;
  /** A later Notification with the same tag replaces this one. */
  readonly tag: string;
}

export class PushFailed extends Schema.TaggedError<PushFailed>()("PushFailed", {
  status: Schema.optional(Schema.Int),
  cause: Schema.optional(Schema.Defect()),
}) {}

/** How long a push service keeps a message for an offline Device. */
const TTL_SECONDS = 24 * 60 * 60;

/** How long a VAPID token is good for; RFC 8292 allows up to 24 hours. */
const VAPID_SECONDS = 12 * 60 * 60;

/** One record holds the whole message (RFC 8188). */
const RECORD_SIZE = 4096;

const encoder = new TextEncoder();

const concat = (...parts: readonly Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let offset = 0;

  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }

  return out;
};

/** Base64 padding, which base64url leaves out. */
const PADDING = /[=]+$/u;

const decode64 = (value: string, what: string) => {
  const bytes = Base64Url.decode(value.replace(PADDING, ""));

  return Result.isFailure(bytes)
    ? Effect.fail(
        new PushFailed({ cause: new Error(`${what} is not base64url`) })
      )
    : Effect.succeed(bytes.success);
};

/**
 * Encrypts `plaintext` for a Device with `aes128gcm` (RFC 8291, section 3):
 * the header (salt, record size, the server's one-time public key), then a
 * single record. `salt` and `serverKeys` are fresh for every message; tests
 * pass fixed ones.
 */
export const encrypt = Effect.fnUntraced(function* (input: {
  readonly device: Pick<Device, "p256dh" | "auth">;
  readonly plaintext: Uint8Array;
  readonly salt: Uint8Array;
  readonly serverKeys: KeyAgreement.KeyPair<KeyAgreement.Ecdh<"P-256">>;
}) {
  const agreement = yield* KeyAgreement.KeyAgreement;
  const kdf = yield* Kdf.Kdf;
  const aead = yield* Aead.Aead;
  const devicePublic = yield* decode64(input.device.p256dh, "p256dh");
  const authSecret = yield* decode64(input.device.auth, "auth");

  const deviceKey = yield* KeyAgreement.publicKey(
    KeyAgreement.ecdhP256,
    devicePublic
  );

  const serverPublic = yield* KeyAgreement.toBytes(input.serverKeys.publicKey);

  const shared = yield* agreement.deriveSharedSecret(
    input.serverKeys.privateKey,
    deviceKey
  );

  const ikm = yield* kdf.derive(Kdf.hkdfSha256, shared, {
    salt: authSecret,
    length: 32,
    info: concat(encoder.encode("WebPush: info\0"), devicePublic, serverPublic),
  });

  const contentKey = yield* kdf.derive(Kdf.hkdfSha256, ikm, {
    salt: input.salt,
    length: 16,
    info: encoder.encode("Content-Encoding: aes128gcm\0"),
  });

  const nonce = yield* kdf.derive(Kdf.hkdfSha256, ikm, {
    salt: input.salt,
    length: 12,
    info: encoder.encode("Content-Encoding: nonce\0"),
  });

  const key = yield* Aead.key(Aead.aes128Gcm, contentKey);

  // 0x02 ends the last (and only) record, with no padding after it.
  const record = yield* aead.encrypt(
    key,
    concat(input.plaintext, Uint8Array.of(2)),
    { nonce }
  );

  const header = new Uint8Array(21);
  header.set(input.salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = serverPublic.length;

  return concat(header, serverPublic, record);
});

/** The server's VAPID identity: its P-256 key pair and who runs it. */
export interface Vapid {
  readonly publicKey: string;
  readonly privateKey: Signature.PrivateKey<Signature.Ecdsa<"P-256">>;
  /** A `mailto:` or `https:` URL the push service can reach the sender at. */
  readonly subject: string;
}

/** A VAPID key pair as `web-push generate-vapid-keys` prints it. */
export const vapidFromKeys = Effect.fnUntraced(function* (keys: {
  readonly publicKey: string;
  readonly privateKey: string;
  readonly subject: string;
}) {
  const point = yield* decode64(keys.publicKey, "VAPID_PUBLIC_KEY");

  if (point.length !== 65 || point[0] !== 4) {
    return yield* new PushFailed({
      cause: new Error("VAPID_PUBLIC_KEY is not an uncompressed P-256 point"),
    });
  }

  const privateKey = yield* KeyFormat.decodePrivate(
    KeyFormat.jwk,
    Signature.ecdsaP256,
    {
      kty: "EC",
      crv: "P-256",
      d: keys.privateKey.replace(PADDING, ""),
      x: Base64Url.encode(point.subarray(1, 33)),
      y: Base64Url.encode(point.subarray(33)),
    }
  );

  return {
    publicKey: keys.publicKey.replace(PADDING, ""),
    privateKey,
    subject: keys.subject,
  } satisfies Vapid;
});

const json64 = (value: Readonly<Record<string, string | number>>) =>
  Base64Url.encode(encoder.encode(JSON.stringify(value)));

/** The `Authorization` header for one push service (RFC 8292, section 3). */
export const vapidAuthorization = Effect.fnUntraced(function* (
  vapid: Vapid,
  endpoint: URL,
  now: DateTime.Utc
) {
  const signer = yield* Signature.Signature;

  const unsigned = `${json64({ typ: "JWT", alg: "ES256" })}.${json64({
    aud: endpoint.origin,
    exp: Math.floor(DateTime.toEpochMillis(now) / 1000) + VAPID_SECONDS,
    sub: vapid.subject,
  })}`;

  const signature = yield* signer.sign(
    vapid.privateKey,
    encoder.encode(unsigned)
  );

  return `vapid t=${unsigned}.${Base64Url.encode(signature)}, k=${vapid.publicKey}`;
});

export const make = (vapid: Option.Option<Vapid>) =>
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    const random = yield* SecureRandom.SecureRandom;
    const agreement = yield* KeyAgreement.KeyAgreement;

    const context = yield* Effect.context<
      Aead.Aead | Kdf.Kdf | KeyAgreement.KeyAgreement | Signature.Signature
    >();

    return WebPush.of({
      publicKey: Option.map(vapid, (v) => v.publicKey),
      send: Effect.fn("notifications.webPush.send")(
        function* (device, message) {
          if (Option.isNone(vapid)) {
            return yield* new PushFailed({
              cause: new Error("No VAPID keys"),
            });
          }

          const endpoint = new URL(device.endpoint);

          const body = yield* encrypt({
            device,
            plaintext: encoder.encode(JSON.stringify(message)),
            salt: yield* random.randomBytes(16),
            serverKeys: yield* agreement.generateKeyPair(KeyAgreement.ecdhP256),
          });

          const authorization = yield* vapidAuthorization(
            vapid.value,
            endpoint,
            yield* DateTime.now
          );

          const response = yield* client.execute(
            HttpClientRequest.post(endpoint).pipe(
              HttpClientRequest.setHeaders({
                authorization,
                "content-encoding": "aes128gcm",
                ttl: String(TTL_SECONDS),
                urgency: "normal",
              }),
              HttpClientRequest.bodyUint8Array(body, "application/octet-stream")
            )
          );

          if (response.status === 404 || response.status === 410) {
            return "gone" as const;
          }

          if (response.status < 200 || response.status >= 300) {
            return yield* new PushFailed({ status: response.status });
          }

          return "sent" as const;
        },
        (effect) => Effect.provide(effect, context),
        Effect.catchTags({
          CryptoError: (cause) => Effect.fail(new PushFailed({ cause })),
          HttpClientError: (cause) => Effect.fail(new PushFailed({ cause })),
        })
      ),
    });
  });

export interface WebPushOptions {
  readonly keys: Option.Option<{
    readonly publicKey: string;
    readonly privateKey: Redacted.Redacted;
  }>;
  readonly subject: string;
}

const crypto = Layer.mergeAll(
  Aead.layerWebCrypto,
  KeyAgreement.layerWebCrypto,
  Signature.layerWebCrypto,
  Kdf.layerWebCrypto
);

/** Bad VAPID keys stop the deploy, like any other bad secret. */
export const layerWithOptions = (options: WebPushOptions) =>
  Layer.effect(
    WebPush,
    Effect.gen(function* () {
      const vapid = yield* Option.match(options.keys, {
        onNone: () => Effect.succeed(Option.none<Vapid>()),
        onSome: (keys) =>
          vapidFromKeys({
            publicKey: keys.publicKey,
            privateKey: Redacted.value(keys.privateKey),
            subject: options.subject,
          }).pipe(Effect.map(Option.some), Effect.orDie),
      });

      return yield* make(vapid);
    })
  ).pipe(Layer.provide(crypto));

const optionalString = (name: string) =>
  Config.String(name).pipe(
    Config.withDefault(""),
    Config.map((value) => Option.liftPredicate(value, (v) => v !== ""))
  );

/**
 * `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`, base64url, as
 * `npx web-push generate-vapid-keys` prints them. Without both, the
 * server sends no Notifications and the Notifications page says so.
 */
export const config: Config.Config<WebPushOptions> = Config.all({
  publicKey: optionalString("VAPID_PUBLIC_KEY"),
  privateKey: Config.Redacted("VAPID_PRIVATE_KEY").pipe(
    Config.option,
    Config.map(Option.filter((value) => Redacted.value(value) !== ""))
  ),
  // The deploy passes an unset variable as "", so empty means the default.
  subject: optionalString("VAPID_SUBJECT").pipe(
    Config.map(Option.getOrElse(() => "https://padukan.ahargunyllib.dev"))
  ),
}).pipe(
  Config.map(({ publicKey, privateKey, subject }) => ({
    keys: Option.zipWith(publicKey, privateKey, (pub, priv) => ({
      publicKey: pub,
      privateKey: priv,
    })),
    subject,
  }))
);
