import { D1Client } from "@effect/sql-d1";
import type { AccessTokenId, UserId } from "@padukan/domain";
import {
  AccessToken,
  AccessTokenNotFound,
  InvalidAccessToken,
  Timestamp,
  User,
} from "@padukan/domain";
import type { DateTime } from "effect";
import { Context, Effect, Layer, Schema } from "effect";

import { persistenceDefect } from "../issues/store";

/** Who a secret belongs to, and when it was last used. */
export interface Holder {
  readonly tokenId: AccessTokenId;
  readonly lastUsedAt: AccessToken["lastUsedAt"];
  readonly user: User;
}

export interface StoreShape {
  /** The User's Access Tokens, newest first. */
  readonly list: (input: {
    readonly userId: UserId;
  }) => Effect.Effect<readonly AccessToken[]>;
  readonly create: (input: {
    readonly userId: UserId;
    readonly accessToken: AccessToken;
    readonly tokenHash: string;
  }) => Effect.Effect<void>;
  /** Fails with AccessTokenNotFound if the token isn't the User's. */
  readonly delete: (input: {
    readonly userId: UserId;
    readonly id: AccessTokenId;
  }) => Effect.Effect<void, AccessTokenNotFound>;
  readonly findByHash: (input: {
    readonly tokenHash: string;
  }) => Effect.Effect<Holder, InvalidAccessToken>;
  readonly touch: (input: {
    readonly id: AccessTokenId;
    readonly at: DateTime.Utc;
  }) => Effect.Effect<void>;
}

export class Store extends Context.Service<Store, StoreShape>()(
  "@api/access-tokens/store"
) {}

/** One Access Token joined to its User, flat as D1 returns it. */
const HolderRow = Schema.Struct({
  tokenId: AccessToken.fields.id,
  lastUsedAt: AccessToken.fields.lastUsedAt,
  ...User.fields,
});

export const make = Effect.gen(function* () {
  const d1 = yield* D1Client.D1Client;
  const decodeTokens = Schema.decodeUnknownEffect(Schema.Array(AccessToken));
  const decodeHolders = Schema.decodeUnknownEffect(Schema.Array(HolderRow));
  const encodeTimestamp = Schema.encodeEffect(Timestamp);

  return Store.of({
    list: ({ userId }) =>
      d1`SELECT id, name, created_at, last_used_at FROM access_token
          WHERE user_id = ${userId}
          ORDER BY created_at DESC`.pipe(
        Effect.flatMap(decodeTokens),
        Effect.catchTags({
          SqlError: persistenceDefect("accessTokens.store.list"),
          SchemaError: persistenceDefect("accessTokens.store.list"),
        })
      ),
    create: ({ userId, accessToken, tokenHash }) =>
      Effect.gen(function* () {
        yield* d1`INSERT INTO access_token ${d1.insert({
          id: accessToken.id,
          userId,
          name: accessToken.name,
          tokenHash,
          createdAt: yield* encodeTimestamp(accessToken.createdAt),
        })}`;
      }).pipe(
        Effect.catchTags({
          SqlError: persistenceDefect("accessTokens.store.create"),
          SchemaError: persistenceDefect("accessTokens.store.create"),
        })
      ),
    delete: ({ userId, id }) =>
      d1<{ id: string }>`DELETE FROM access_token
          WHERE id = ${id} AND user_id = ${userId}
          RETURNING id`.pipe(
        Effect.catchTag(
          "SqlError",
          persistenceDefect("accessTokens.store.delete")
        ),
        Effect.flatMap((deleted) =>
          deleted.length === 0
            ? Effect.fail(new AccessTokenNotFound())
            : Effect.void
        )
      ),
    findByHash: ({ tokenHash }) =>
      Effect.gen(function* () {
        const [row] = yield* d1`SELECT t.id AS token_id, t.last_used_at,
              u.id, u.email, u.name, u.created_at, u.updated_at
            FROM access_token t
            JOIN users u ON u.id = t.user_id
            WHERE t.token_hash = ${tokenHash}`.pipe(
          Effect.flatMap(decodeHolders)
        );

        if (row === undefined) {
          return yield* new InvalidAccessToken();
        }

        const { tokenId, lastUsedAt, ...user } = row;

        return { tokenId, lastUsedAt, user };
      }).pipe(
        Effect.catchTags({
          SqlError: persistenceDefect("accessTokens.store.findByHash"),
          SchemaError: persistenceDefect("accessTokens.store.findByHash"),
        })
      ),
    touch: ({ id, at }) =>
      Effect.gen(function* () {
        yield* d1`UPDATE access_token
            SET last_used_at = ${yield* encodeTimestamp(at)}
            WHERE id = ${id}`;
      }).pipe(
        Effect.catchTags({
          SqlError: persistenceDefect("accessTokens.store.touch"),
          SchemaError: persistenceDefect("accessTokens.store.touch"),
        })
      ),
  });
});

export const layer = Layer.effect(Store, make);
