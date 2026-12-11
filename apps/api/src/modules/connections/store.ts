import { D1Client } from "@effect/sql-d1";
import type { ConnectionLabel, UserId } from "@padukan/domain";
import {
  Connection,
  ConnectionId,
  ConnectionNotFound,
  PersistenceError,
  ProviderId,
} from "@padukan/domain";
import type { ProviderSource } from "@padukan/providers";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";
import type { SqlError } from "effect/sql";

/** The `credential` row behind a Connection, as TokenService needs it. */
export const CredentialRow = Schema.Struct({
  credentialId: Schema.String,
  connectionId: ConnectionId,
  provider: ProviderId,
  externalAccountId: Schema.String,
  identityExternalId: Schema.String,
  accessTokenEnc: Schema.String,
  refreshTokenEnc: Schema.NullOr(Schema.String),
  tokenExpiresAt: Schema.NullOr(Schema.String),
  tokenVersion: Schema.Finite,
  status: Schema.Literals(["active", "needs_reconnect"]),
});

export type CredentialRow = typeof CredentialRow.Type;

/** A Connection without a Credential, as TokenService needs it. */
export const OwnConnectionRow = Schema.Struct({
  connectionId: ConnectionId,
  provider: ProviderId,
  externalAccountId: Schema.String,
  identityExternalId: Schema.String,
});

export type OwnConnectionRow = typeof OwnConnectionRow.Type;

export interface SealedTokens {
  readonly accessTokenEnc: string;
  readonly refreshTokenEnc: Option.Option<string>;
  readonly tokenExpiresAt: Option.Option<DateTime.Utc>;
}

export interface StoreShape {
  readonly list: (input: {
    readonly userId: UserId;
  }) => Effect.Effect<readonly Connection[]>;
  readonly find: (input: {
    readonly userId: UserId;
    readonly id: ConnectionId;
  }) => Effect.Effect<Connection, ConnectionNotFound>;
  readonly findByAccount: (input: {
    readonly userId: UserId;
    readonly provider: ProviderId;
    readonly externalAccountId: string;
  }) => Effect.Effect<
    Option.Option<{ readonly id: ConnectionId; readonly credentialId: string }>
  >;
  /**
   * Writes the tokens of one grant. A new Credential is created; an existing
   * one gets the new tokens and becomes active again.
   */
  readonly saveCredential: (input: {
    readonly userId: UserId;
    readonly credentialId: string;
    readonly provider: ProviderId;
    readonly tokens: SealedTokens;
  }) => Effect.Effect<void>;
  readonly create: (input: {
    readonly userId: UserId;
    readonly id: ConnectionId;
    readonly credentialId: string;
    readonly provider: ProviderId;
    readonly externalAccountId: string;
    readonly label: ConnectionLabel;
    readonly displayName: string;
    readonly identity: { readonly externalId: string; readonly name: string };
  }) => Effect.Effect<void>;
  /**
   * Reconnect: a fresh Identity for an existing Connection, now backed by
   * `credentialId`.
   */
  readonly reconnect: (input: {
    readonly id: ConnectionId;
    readonly credentialId: string;
    readonly displayName: string;
    readonly identity: { readonly externalId: string; readonly name: string };
  }) => Effect.Effect<void>;
  /** Deletes the User's Credentials that no Connection uses any more. */
  readonly dropUnusedCredentials: (input: {
    readonly userId: UserId;
  }) => Effect.Effect<void>;
  readonly rename: (input: {
    readonly userId: UserId;
    readonly id: ConnectionId;
    readonly label: ConnectionLabel;
  }) => Effect.Effect<void, ConnectionNotFound>;
  readonly remove: (input: {
    readonly userId: UserId;
    readonly id: ConnectionId;
  }) => Effect.Effect<void, ConnectionNotFound>;
  readonly replaceSources: (input: {
    readonly connectionId: ConnectionId;
    /** Each with a new id, used only if the Source is new. */
    readonly sources: readonly (ProviderSource & { readonly id: string })[];
  }) => Effect.Effect<void>;

  readonly credential: (input: {
    readonly connectionId: ConnectionId;
  }) => Effect.Effect<CredentialRow, ConnectionNotFound>;
  /**
   * A Connection with no Credential, such as the Native one: Padukan is its
   * Provider, so there is no token to hold.
   */
  readonly withoutCredential: (input: {
    readonly connectionId: ConnectionId;
  }) => Effect.Effect<OwnConnectionRow, ConnectionNotFound>;
  /**
   * Writes refreshed tokens only if nobody else did since `tokenVersion`.
   * Returns false when another request won the race.
   */
  readonly swapTokens: (input: {
    readonly credentialId: string;
    readonly tokenVersion: number;
    readonly tokens: SealedTokens;
  }) => Effect.Effect<boolean>;
  readonly markNeedsReconnect: (input: {
    readonly credentialId: string;
  }) => Effect.Effect<void>;
}

export class Store extends Context.Service<Store, StoreShape>()(
  "@api/connections/store"
) {}

const CONNECTION_COLUMNS = `c.id, c.provider, c.label, c.display_name, c.identity_name,
  COALESCE(k.status, 'active') AS status, c.last_synced_at`;

const persistenceDefect =
  (op: string) =>
  (e: SqlError.SqlError | Schema.SchemaError): Effect.Effect<never> =>
    Effect.die(PersistenceError.make({ op, cause: e }));

const iso = (value: Option.Option<DateTime.Utc>) =>
  Option.getOrNull(Option.map(value, DateTime.formatIso));

export const make = Effect.gen(function* () {
  const d1 = yield* D1Client.D1Client;

  const decodeConnections = Schema.decodeUnknownEffect(
    Schema.Array(Connection)
  );

  const decodeCredential = Schema.decodeUnknownEffect(
    Schema.Array(CredentialRow)
  );

  const decodeOwn = Schema.decodeUnknownEffect(Schema.Array(OwnConnectionRow));

  const now = Effect.map(DateTime.now, DateTime.formatIso);

  const find: StoreShape["find"] = ({ userId, id }) =>
    d1`SELECT ${d1.literal(CONNECTION_COLUMNS)} FROM connection c
       LEFT JOIN credential k ON k.id = c.credential_id
       WHERE c.user_id = ${userId} AND c.id = ${id}`.pipe(
      Effect.flatMap(decodeConnections),
      Effect.catchTags({
        SqlError: persistenceDefect("connections.store.find"),
        SchemaError: persistenceDefect("connections.store.find"),
      }),
      Effect.flatMap((rows) =>
        rows[0] === undefined
          ? Effect.fail(ConnectionNotFound.make())
          : Effect.succeed(rows[0])
      )
    );

  return Store.of({
    list: ({ userId }) =>
      d1`SELECT ${d1.literal(CONNECTION_COLUMNS)} FROM connection c
         LEFT JOIN credential k ON k.id = c.credential_id
         WHERE c.user_id = ${userId} ORDER BY c.created_at`.pipe(
        Effect.flatMap(decodeConnections),
        Effect.catchTags({
          SqlError: persistenceDefect("connections.store.list"),
          SchemaError: persistenceDefect("connections.store.list"),
        })
      ),

    find,

    findByAccount: ({ userId, provider, externalAccountId }) =>
      d1<{ id: ConnectionId; credentialId: string | null }>`
        SELECT id, credential_id FROM connection
        WHERE user_id = ${userId} AND provider = ${provider}
          AND external_account_id = ${externalAccountId}`.pipe(
        Effect.map((rows) =>
          Option.flatMap(Option.fromUndefinedOr(rows[0]), (row) =>
            row.credentialId === null
              ? Option.none()
              : Option.some({ id: row.id, credentialId: row.credentialId })
          )
        ),
        Effect.catchTag(
          "SqlError",
          persistenceDefect("connections.store.findByAccount")
        )
      ),

    saveCredential: (input) =>
      Effect.gen(function* () {
        const at = yield* now;
        yield* d1`INSERT INTO credential ${d1.insert({
          id: input.credentialId,
          userId: input.userId,
          provider: input.provider,
          accessTokenEnc: input.tokens.accessTokenEnc,
          refreshTokenEnc: Option.getOrNull(input.tokens.refreshTokenEnc),
          tokenExpiresAt: iso(input.tokens.tokenExpiresAt),
          tokenVersion: 0,
          status: "active",
          createdAt: at,
          updatedAt: at,
        })} ON CONFLICT (id) DO UPDATE SET
            access_token_enc = excluded.access_token_enc,
            refresh_token_enc = excluded.refresh_token_enc,
            token_expires_at = excluded.token_expires_at,
            token_version = token_version + 1,
            status = 'active',
            updated_at = excluded.updated_at`;
      }).pipe(
        Effect.catchTag(
          "SqlError",
          persistenceDefect("connections.store.saveCredential")
        )
      ),

    create: (input) =>
      Effect.gen(function* () {
        const at = yield* now;
        yield* d1`INSERT INTO connection ${d1.insert({
          id: input.id,
          userId: input.userId,
          credentialId: input.credentialId,
          provider: input.provider,
          externalAccountId: input.externalAccountId,
          label: input.label,
          displayName: input.displayName,
          identityExternalId: input.identity.externalId,
          identityName: input.identity.name,
          createdAt: at,
          updatedAt: at,
        })}`;
      }).pipe(
        Effect.catchTag(
          "SqlError",
          persistenceDefect("connections.store.create")
        )
      ),

    reconnect: (input) =>
      Effect.gen(function* () {
        const at = yield* now;
        yield* d1`UPDATE connection SET
            credential_id = ${input.credentialId},
            display_name = ${input.displayName},
            identity_external_id = ${input.identity.externalId},
            identity_name = ${input.identity.name},
            updated_at = ${at}
          WHERE id = ${input.id}`;
      }).pipe(
        Effect.catchTag(
          "SqlError",
          persistenceDefect("connections.store.reconnect")
        )
      ),

    dropUnusedCredentials: ({ userId }) =>
      d1`DELETE FROM credential WHERE user_id = ${userId}
          AND NOT EXISTS (SELECT 1 FROM connection c WHERE c.credential_id = credential.id)`.pipe(
        Effect.asVoid,
        Effect.catchTag(
          "SqlError",
          persistenceDefect("connections.store.dropUnusedCredentials")
        )
      ),

    rename: ({ userId, id, label }) =>
      Effect.gen(function* () {
        const at = yield* now;

        const rows =
          yield* d1`UPDATE connection SET label = ${label}, updated_at = ${at}
          WHERE user_id = ${userId} AND id = ${id} RETURNING id`.pipe(
            Effect.catchTag(
              "SqlError",
              persistenceDefect("connections.store.rename")
            )
          );

        return rows.length === 0 ? yield* ConnectionNotFound.make() : undefined;
      }),

    remove: ({ userId, id }) =>
      Effect.gen(function* () {
        // A Connection without a Credential (Native) is Padukan's own. It
        // can't be disconnected, so it isn't found here.
        const rows = yield* d1<{ credentialId: string | null }>`
          DELETE FROM connection WHERE user_id = ${userId} AND id = ${id}
            AND credential_id IS NOT NULL
          RETURNING credential_id`;

        const [row] = rows;

        if (row === undefined) {
          return yield* ConnectionNotFound.make();
        }

        // A Credential with no Connection left has nothing to do.
        return row.credentialId === null
          ? undefined
          : yield* Effect.asVoid(
              d1`DELETE FROM credential WHERE id = ${row.credentialId}
                AND NOT EXISTS (SELECT 1 FROM connection WHERE credential_id = ${row.credentialId})`
            );
      }).pipe(
        Effect.catchTag(
          "SqlError",
          persistenceDefect("connections.store.remove")
        )
      ),

    replaceSources: ({ connectionId, sources }) =>
      Effect.gen(function* () {
        for (const source of sources) {
          yield* d1`INSERT INTO source ${d1.insert({
            id: source.id,
            connectionId,
            externalId: source.externalId,
            kind: source.kind,
            name: source.name,
            key: Option.getOrNull(source.key),
            followed: 0,
          })} ON CONFLICT (connection_id, external_id)
            DO UPDATE SET name = excluded.name, key = excluded.key`;
        }
      }).pipe(
        Effect.catchTag(
          "SqlError",
          persistenceDefect("connections.store.replaceSources")
        )
      ),

    credential: ({ connectionId }) =>
      d1`SELECT k.id AS credential_id, c.id AS connection_id, c.provider,
            c.external_account_id, c.identity_external_id,
            k.access_token_enc, k.refresh_token_enc, k.token_expires_at,
            k.token_version, k.status
          FROM connection c JOIN credential k ON k.id = c.credential_id
          WHERE c.id = ${connectionId}`.pipe(
        Effect.flatMap(decodeCredential),
        Effect.catchTags({
          SqlError: persistenceDefect("connections.store.credential"),
          SchemaError: persistenceDefect("connections.store.credential"),
        }),
        Effect.flatMap((rows) =>
          rows[0] === undefined
            ? Effect.fail(ConnectionNotFound.make())
            : Effect.succeed(rows[0])
        )
      ),

    withoutCredential: ({ connectionId }) =>
      d1`SELECT id AS connection_id, provider, external_account_id,
            identity_external_id
          FROM connection
          WHERE id = ${connectionId} AND credential_id IS NULL`.pipe(
        Effect.flatMap(decodeOwn),
        Effect.catchTags({
          SqlError: persistenceDefect("connections.store.withoutCredential"),
          SchemaError: persistenceDefect("connections.store.withoutCredential"),
        }),
        Effect.flatMap((rows) =>
          rows[0] === undefined
            ? Effect.fail(ConnectionNotFound.make())
            : Effect.succeed(rows[0])
        )
      ),

    swapTokens: ({ credentialId, tokenVersion, tokens }) =>
      Effect.gen(function* () {
        const at = yield* now;

        const rows = yield* d1`UPDATE credential SET
            access_token_enc = ${tokens.accessTokenEnc},
            refresh_token_enc = ${Option.getOrNull(tokens.refreshTokenEnc)},
            token_expires_at = ${iso(tokens.tokenExpiresAt)},
            token_version = token_version + 1,
            updated_at = ${at}
          WHERE id = ${credentialId} AND token_version = ${tokenVersion}
          RETURNING id`;

        return rows.length > 0;
      }).pipe(
        Effect.catchTag(
          "SqlError",
          persistenceDefect("connections.store.swapTokens")
        )
      ),

    markNeedsReconnect: ({ credentialId }) =>
      Effect.gen(function* () {
        const at = yield* now;
        yield* d1`UPDATE credential SET status = 'needs_reconnect', updated_at = ${at}
          WHERE id = ${credentialId}`;
      }).pipe(
        Effect.catchTag(
          "SqlError",
          persistenceDefect("connections.store.markNeedsReconnect")
        )
      ),
  });
});

export const layer = Layer.effect(Store, make);
