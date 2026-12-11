import type {
  AccessToken,
  AccessTokenName,
  AccessTokenNotFound,
  InvalidAccessToken,
  User,
  UserId,
} from "@padukan/domain";
import { AccessTokenId, AccessTokenSecret } from "@padukan/domain";
import {
  Context,
  DateTime,
  Duration,
  Effect,
  Layer,
  Option,
  Redacted,
} from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { Base64Url, Hex } from "effect/encoding";

import * as Store from "./store";

/** Marks a Padukan secret, so secret scanners and people can spot one. */
export const SECRET_PREFIX = "pdk_";

/** `last_used_at` is written at most this often, to keep D1 writes low. */
export const TOUCH_EVERY = Duration.hours(1);

export interface AccessTokensShape {
  readonly list: (input: {
    readonly userId: UserId;
  }) => Effect.Effect<readonly AccessToken[]>;
  /** A new Access Token and its secret. The secret is never readable again. */
  readonly create: (input: {
    readonly userId: UserId;
    readonly name: AccessTokenName;
  }) => Effect.Effect<{
    readonly accessToken: AccessToken;
    readonly secret: AccessTokenSecret;
  }>;
  readonly revoke: (input: {
    readonly userId: UserId;
    readonly id: AccessTokenId;
  }) => Effect.Effect<void, AccessTokenNotFound>;
  /** The User a secret acts as. Fails if the secret is unknown or revoked. */
  readonly verify: (input: {
    readonly secret: AccessTokenSecret;
  }) => Effect.Effect<User, InvalidAccessToken>;
}

export class AccessTokens extends Context.Service<
  AccessTokens,
  AccessTokensShape
>()("@api/access-tokens/access-tokens") {}

export const make = Effect.gen(function* () {
  const store = yield* Store.Store;
  const secureRandom = yield* SecureRandom.SecureRandom;
  const digest = yield* Digest.Digest;

  const hash = Effect.fnUntraced(function* (secret: AccessTokenSecret) {
    return yield* digest
      .digest(Digest.sha256, new TextEncoder().encode(Redacted.value(secret)))
      .pipe(Effect.map(Hex.encode));
  });

  return AccessTokens.of({
    list: Effect.fn("accessTokens.list")(function* ({ userId }) {
      return yield* store.list({ userId });
    }),
    create: Effect.fn("accessTokens.create")(function* ({ userId, name }) {
      const secret = AccessTokenSecret.make(
        Redacted.make(
          `${SECRET_PREFIX}${Base64Url.encode(yield* secureRandom.randomBytes(32))}`
        )
      );

      const accessToken: AccessToken = {
        id: AccessTokenId.make(yield* secureRandom.uuidV4()),
        name,
        createdAt: yield* DateTime.now,
        lastUsedAt: Option.none(),
      };

      yield* store.create({
        userId,
        accessToken,
        tokenHash: yield* hash(secret),
      });

      return { accessToken, secret };
    }),
    revoke: Effect.fn("accessTokens.revoke")(function* ({ userId, id }) {
      yield* store.delete({ userId, id });
    }),
    verify: Effect.fn("accessTokens.verify")(function* ({ secret }) {
      const holder = yield* store.findByHash({
        tokenHash: yield* hash(secret),
      });

      const now = yield* DateTime.now;

      const stale = Option.match(holder.lastUsedAt, {
        onNone: () => true,
        onSome: (at) =>
          DateTime.isGreaterThanOrEqualTo(
            now,
            DateTime.addDuration(at, TOUCH_EVERY)
          ),
      });

      if (stale) {
        yield* store.touch({ id: holder.tokenId, at: now });
      }

      return holder.user;
    }),
  });
});

export const layer = Layer.effect(AccessTokens, make).pipe(
  Layer.provideMerge(Store.layer)
);
