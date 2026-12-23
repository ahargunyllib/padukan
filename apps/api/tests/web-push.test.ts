/// <reference types="node" />
import { Effect, Layer, Option, Redacted, Result } from "effect";
import {
  Aead,
  Kdf,
  KeyAgreement,
  KeyFormat,
  SecureRandom,
} from "effect/crypto";
import { Base64Url } from "effect/encoding";
import type { HttpClientRequest } from "effect/http";
import { HttpClient, HttpClientResponse } from "effect/http";
import { describe, expect, it } from "vite-plus/test";

import * as WebPush from "../src/modules/notifications/web-push.ts";

const bytes = (value: string) => {
  const decoded = Base64Url.decode(value);

  if (Result.isFailure(decoded)) {
    throw new Error(`Not base64url: ${value}`);
  }

  return decoded.success;
};

const crypto = Layer.mergeAll(
  Aead.layerWebCrypto,
  KeyAgreement.layerWebCrypto,
  Kdf.layerWebCrypto
).pipe(Layer.provideMerge(SecureRandom.layerWebCrypto));

const run = async <A, E>(
  effect: Effect.Effect<
    A,
    E,
    Aead.Aead | KeyAgreement.KeyAgreement | Kdf.Kdf | SecureRandom.SecureRandom
  >
) => await Effect.runPromise(Effect.provide(effect, crypto));

/** A P-256 key pair from its raw private scalar and public point. */
const ecdhPair = (privateKey: string, publicKey: string) =>
  Effect.gen(function* () {
    const point = bytes(publicKey);

    return {
      privateKey: yield* KeyFormat.decodePrivate(
        KeyFormat.jwk,
        KeyAgreement.ecdhP256,
        {
          kty: "EC",
          crv: "P-256",
          d: privateKey,
          x: Base64Url.encode(point.subarray(1, 33)),
          y: Base64Url.encode(point.subarray(33)),
        }
      ),
      publicKey: yield* KeyAgreement.publicKey(KeyAgreement.ecdhP256, point),
    };
  });

/** What a browser does with a message: RFC 8291, section 3, backwards. */
const decrypt = (
  body: Uint8Array,
  device: KeyAgreement.KeyPair<KeyAgreement.Ecdh<"P-256">>,
  auth: Uint8Array
) =>
  Effect.gen(function* () {
    const agreement = yield* KeyAgreement.KeyAgreement;
    const kdf = yield* Kdf.Kdf;
    const aead = yield* Aead.Aead;
    const salt = body.subarray(0, 16);
    const idLength = body[20] ?? 0;
    const serverPublic = body.subarray(21, 21 + idLength);
    const devicePublic = yield* KeyAgreement.toBytes(device.publicKey);

    const shared = yield* agreement.deriveSharedSecret(
      device.privateKey,
      yield* KeyAgreement.publicKey(KeyAgreement.ecdhP256, serverPublic)
    );

    const encoder = new TextEncoder();

    const ikm = yield* kdf.derive(Kdf.hkdfSha256, shared, {
      salt: auth,
      length: 32,
      info: new Uint8Array([
        ...encoder.encode("WebPush: info\0"),
        ...devicePublic,
        ...serverPublic,
      ]),
    });

    const key = yield* kdf.derive(Kdf.hkdfSha256, ikm, {
      salt,
      length: 16,
      info: encoder.encode("Content-Encoding: aes128gcm\0"),
    });

    const nonce = yield* kdf.derive(Kdf.hkdfSha256, ikm, {
      salt,
      length: 12,
      info: encoder.encode("Content-Encoding: nonce\0"),
    });

    const plain = yield* aead.decrypt(
      yield* Aead.key(Aead.aes128Gcm, key),
      body.subarray(21 + idLength),
      { nonce }
    );

    expect(plain.at(-1)).toBe(2);

    return new TextDecoder().decode(plain.subarray(0, -1));
  });

/** A VAPID key pair in the form `web-push generate-vapid-keys` prints. */
const vapidKeys = async () => {
  const pair = await globalThis.crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );

  const jwk = await globalThis.crypto.subtle.exportKey("jwk", pair.privateKey);

  return {
    publicKey: Base64Url.encode(
      new Uint8Array([4, ...bytes(jwk.x ?? ""), ...bytes(jwk.y ?? "")])
    ),
    privateKey: jwk.d ?? "",
    verifyKey: pair.publicKey,
  };
};

describe("Web Push encryption", () => {
  it("matches the example in RFC 8291, appendix A", async () => {
    const body = await run(
      Effect.gen(function* () {
        return yield* WebPush.encrypt({
          device: {
            p256dh:
              "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
            // The RFC's published example secret, not a real one. GitGuardian
            // reads `ggignore` only on the secret's own line.
            // oxlint-disable-next-line no-inline-comments
            auth: "BTBZMqHH6r4Tts7J_aSIgg", // ggignore
          },
          plaintext: new TextEncoder().encode(
            "When I grow up, I want to be a watermelon"
          ),
          salt: bytes("DGv6ra1nlYgDCS1FRnbzlw"),
          serverKeys: yield* ecdhPair(
            "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
            "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"
          ),
        });
      })
    );

    expect(Base64Url.encode(body)).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
    );
  });
});

/** A WebPush that posts to a push service answering `status`. */
const setupSend = async (status: number) => {
  const keys = await vapidKeys();
  const sent: HttpClientRequest.HttpClientRequest[] = [];

  const client = HttpClient.make((request) =>
    Effect.sync(() => {
      sent.push(request);

      return HttpClientResponse.fromWeb(
        request,
        new Response(null, { status })
      );
    })
  );

  const layer = WebPush.layerWithOptions({
    keys: Option.some({
      publicKey: keys.publicKey,
      privateKey: Redacted.make(keys.privateKey),
    }),
    subject: "https://padukan.example",
  }).pipe(
    Layer.provide(Layer.succeed(HttpClient.HttpClient, client)),
    Layer.provideMerge(crypto)
  );

  const device = await run(
    Effect.gen(function* () {
      const agreement = yield* KeyAgreement.KeyAgreement;
      const random = yield* SecureRandom.SecureRandom;

      return {
        keys: yield* agreement.generateKeyPair(KeyAgreement.ecdhP256),
        auth: yield* random.randomBytes(16),
      };
    })
  );

  const send = async () =>
    await Effect.runPromise(
      Effect.provide(
        Effect.gen(function* () {
          const push = yield* WebPush.WebPush;

          return yield* push.send(
            {
              endpoint: "https://web.push.apple.com/QGxyz",
              p256dh: Base64Url.encode(
                yield* KeyAgreement.toBytes(device.keys.publicKey)
              ),
              auth: Base64Url.encode(device.auth),
            },
            {
              title: "Needs your reply",
              body: "ENG-1 Retry webhook deliveries",
              url: "/needs-reply",
              tag: "issue-1",
            }
          );
        }),
        layer
      )
    );

  return { keys, sent, device, send };
};

/** Sends one message to a push service that accepts it. */
const sendOne = async () => {
  const sending = await setupSend(201);

  await expect(sending.send()).resolves.toBe("sent");

  const [request] = sending.sent;

  if (request === undefined) {
    throw new Error("Expected one request");
  }

  return { ...sending, request };
};

describe("sending a Web Push message", () => {
  it("posts to the Device's endpoint as aes128gcm", async () => {
    const { request } = await sendOne();

    expect(request.url).toBe("https://web.push.apple.com/QGxyz");
    expect(request.headers).toMatchObject({
      "content-encoding": "aes128gcm",
      ttl: "86400",
    });
  });

  it("encrypts the message so only the Device can read it", async () => {
    const { request, device } = await sendOne();

    if (request.body._tag !== "Uint8Array") {
      throw new Error("Expected a byte body");
    }

    const message = await run(
      decrypt(request.body.body, device.keys, device.auth)
    );

    expect(JSON.parse(message)).toStrictEqual({
      title: "Needs your reply",
      body: "ENG-1 Retry webhook deliveries",
      url: "/needs-reply",
      tag: "issue-1",
    });
  });

  it("signs a VAPID token for the push service's origin", async () => {
    const { request, keys } = await sendOne();

    // The key whose public half rides along as `k` signs the token.
    const match = /^vapid t=(?<token>[^,]+), k=(?<key>.+)$/u.exec(
      request.headers.authorization ?? ""
    );

    expect(match?.groups?.key).toBe(keys.publicKey);

    const [header = "", claims = "", signature = ""] = (
      match?.groups?.token ?? ""
    ).split(".");

    expect(JSON.parse(new TextDecoder().decode(bytes(claims)))).toMatchObject({
      aud: "https://web.push.apple.com",
      sub: "https://padukan.example",
    });

    const valid = await globalThis.crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      keys.verifyKey,
      new Uint8Array(bytes(signature)),
      new TextEncoder().encode(`${header}.${claims}`)
    );

    expect(valid).toBeTruthy();
  });

  it("reports a Device the push service no longer knows as gone", async () => {
    const { send } = await setupSend(410);

    await expect(send()).resolves.toBe("gone");
  });
});
