import { D1Client } from "@effect/sql-d1";
import type { UserId, Source } from "@padukan/domain";
import {
  ConnectionId,
  Issue,
  IssueId,
  IssueNotFound,
  PersistenceError,
  SourceId,
  SourceNotFound,
  StatusCategory,
  Timestamp,
} from "@padukan/domain";
import type { ProviderIssue } from "@padukan/providers";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import type { SqlError } from "effect/sql";

/** One `issue` row, flat as D1 returns it. */
const IssueRow = Schema.Struct({
  id: IssueId,
  connectionId: Schema.String,
  sourceId: SourceId,
  sourceName: Schema.String,
  key: Schema.String,
  title: Schema.String,
  url: Schema.String,
  statusExternalId: Schema.String,
  statusName: Schema.String,
  statusCategory: StatusCategory,
  statusPosition: Schema.Finite,
  priority: Schema.NullOr(Schema.Finite),
  dueOn: Schema.NullOr(Schema.String),
  externalUpdatedAt: Schema.String,
});

type IssueRow = typeof IssueRow.Type;

const decodeIssue = Schema.decodeUnknownEffect(Issue);

const toIssue = (row: IssueRow) =>
  decodeIssue({
    id: row.id,
    connectionId: row.connectionId,
    sourceId: row.sourceId,
    sourceName: row.sourceName,
    key: row.key,
    title: row.title,
    url: row.url,
    status: {
      externalId: row.statusExternalId,
      name: row.statusName,
      category: row.statusCategory,
      position: row.statusPosition,
    },
    priority: row.priority,
    dueOn: row.dueOn,
    updatedAt: row.externalUpdatedAt,
  });

const SyncCursor = Schema.fromJsonString(Schema.Struct({ since: Timestamp }));

const SyncStateRow = Schema.Struct({
  lastSyncedAt: Schema.NullOr(Schema.String),
  syncCursor: Schema.NullOr(Schema.String),
});

export interface SyncState {
  readonly lastSyncedAt: Option.Option<DateTime.Utc>;
  readonly since: Option.Option<DateTime.Utc>;
}

/** Where an Issue or a Source lives in its Provider. */
export interface ExternalRef {
  readonly connectionId: ConnectionId;
  readonly externalId: string;
}

const ExternalRefRow = Schema.Struct({
  connectionId: ConnectionId,
  externalId: Schema.String,
});

const SourceRow = Schema.Struct({
  id: SourceId,
  connectionId: ConnectionId,
  name: Schema.String,
  key: Schema.NullOr(Schema.String),
});

const ISSUE_COLUMNS = `i.id, i.connection_id, i.source_id, s.name AS source_name, i.key,
  i.title, i.url, i.status_external_id, i.status_name, i.status_category,
  i.status_position, i.priority, i.due_on, i.external_updated_at`;

export interface StoreShape {
  /** Open Issues assigned to the User's Identity, across every Connection. */
  readonly mine: (input: {
    readonly userId: UserId;
  }) => Effect.Effect<readonly Issue[]>;
  /** One Issue, if its Connection belongs to the User. */
  readonly issueRef: (input: {
    readonly userId: UserId;
    readonly id: IssueId;
  }) => Effect.Effect<ExternalRef, IssueNotFound>;
  readonly byExternalId: (
    ref: ExternalRef
  ) => Effect.Effect<Issue, IssueNotFound>;
  /** Every Source of the User's Connections, by Connection then name. */
  readonly listSources: (input: {
    readonly userId: UserId;
  }) => Effect.Effect<readonly Source[]>;
  readonly sourceRef: (input: {
    readonly userId: UserId;
    readonly id: SourceId;
  }) => Effect.Effect<ExternalRef, SourceNotFound>;
  readonly syncState: (input: {
    readonly connectionId: ConnectionId;
  }) => Effect.Effect<SyncState>;
  readonly markSynced: (input: {
    readonly connectionId: ConnectionId;
    readonly since: Option.Option<DateTime.Utc>;
  }) => Effect.Effect<void>;
  /** Open Issues held as "mine", so a pull sees them leave scope. */
  readonly tracked: (input: {
    readonly connectionId: ConnectionId;
  }) => Effect.Effect<readonly string[]>;
  /** Source ids by the Provider's external id. */
  readonly sources: (input: {
    readonly connectionId: ConnectionId;
  }) => Effect.Effect<ReadonlyMap<string, SourceId>>;
  /**
   * Writes the Issues whose `updatedAt` changed and returns how many. Issues
   * in an unknown Source are skipped.
   */
  readonly upsertChanged: (input: {
    readonly connectionId: ConnectionId;
    readonly identityExternalId: string;
    readonly sources: ReadonlyMap<string, SourceId>;
    readonly issues: readonly ProviderIssue[];
  }) => Effect.Effect<number>;
}

export class Store extends Context.Service<Store, StoreShape>()(
  "@api/issues/store"
) {}

/** Kept under D1's 100 bound parameters per query. */
export const TRACKED_LIMIT = 90;

const persistenceDefect =
  (op: string) =>
  (e: SqlError.SqlError | Schema.SchemaError): Effect.Effect<never> =>
    Effect.die(PersistenceError.make({ op, cause: e }));

const parseTime = (value: string | null) =>
  Option.flatMap(Option.fromNullOr(value), DateTime.make);

export const make = Effect.gen(function* () {
  const d1 = yield* D1Client.D1Client;
  const random = yield* SecureRandom.SecureRandom;
  const decodeRows = Schema.decodeUnknownEffect(Schema.Array(IssueRow));
  const decodeRefs = Schema.decodeUnknownEffect(Schema.Array(ExternalRefRow));
  const decodeSources = Schema.decodeUnknownEffect(Schema.Array(SourceRow));
  const decodeState = Schema.decodeUnknownEffect(Schema.Array(SyncStateRow));
  const decodeCursor = Schema.decodeUnknownOption(SyncCursor);
  const encodeCursor = Schema.encodeSync(SyncCursor);

  return Store.of({
    mine: ({ userId }) =>
      d1`SELECT ${d1.literal(ISSUE_COLUMNS)}
          FROM issue i
          JOIN connection c ON c.id = i.connection_id
          JOIN source s ON s.id = i.source_id
          WHERE c.user_id = ${userId} AND i.assigned_to_me = 1 AND i.removed = 0
            AND i.status_category IN ('backlog', 'todo', 'in_progress')
          ORDER BY i.status_position, i.external_updated_at DESC`.pipe(
        Effect.flatMap(decodeRows),
        Effect.flatMap((rows) => Effect.forEach(rows, toIssue)),
        Effect.catchTags({
          SqlError: persistenceDefect("issues.store.mine"),
          SchemaError: persistenceDefect("issues.store.mine"),
        })
      ),

    issueRef: ({ userId, id }) =>
      d1`SELECT i.connection_id, i.external_id FROM issue i
          JOIN connection c ON c.id = i.connection_id
          WHERE i.id = ${id} AND c.user_id = ${userId}`.pipe(
        Effect.flatMap(decodeRefs),
        Effect.catchTags({
          SqlError: persistenceDefect("issues.store.issueRef"),
          SchemaError: persistenceDefect("issues.store.issueRef"),
        }),
        Effect.flatMap(([row]) =>
          row === undefined
            ? Effect.fail(new IssueNotFound())
            : Effect.succeed(row)
        )
      ),

    byExternalId: ({ connectionId, externalId }) =>
      d1`SELECT ${d1.literal(ISSUE_COLUMNS)}
          FROM issue i
          JOIN source s ON s.id = i.source_id
          WHERE i.connection_id = ${connectionId} AND i.external_id = ${externalId}`.pipe(
        Effect.flatMap(decodeRows),
        Effect.catchTags({
          SqlError: persistenceDefect("issues.store.byExternalId"),
          SchemaError: persistenceDefect("issues.store.byExternalId"),
        }),
        Effect.flatMap(([row]) =>
          row === undefined
            ? Effect.fail(new IssueNotFound())
            : toIssue(row).pipe(
                Effect.catchTag(
                  "SchemaError",
                  persistenceDefect("issues.store.byExternalId")
                )
              )
        )
      ),

    listSources: ({ userId }) =>
      d1`SELECT s.id, s.connection_id, s.name, s.key FROM source s
          JOIN connection c ON c.id = s.connection_id
          WHERE c.user_id = ${userId}
          ORDER BY c.created_at, s.name`.pipe(
        Effect.flatMap(decodeSources),
        Effect.map((rows) =>
          rows.map((row) => ({ ...row, key: Option.fromNullOr(row.key) }))
        ),
        Effect.catchTags({
          SqlError: persistenceDefect("issues.store.listSources"),
          SchemaError: persistenceDefect("issues.store.listSources"),
        })
      ),

    sourceRef: ({ userId, id }) =>
      d1`SELECT s.connection_id, s.external_id FROM source s
          JOIN connection c ON c.id = s.connection_id
          WHERE s.id = ${id} AND c.user_id = ${userId}`.pipe(
        Effect.flatMap(decodeRefs),
        Effect.catchTags({
          SqlError: persistenceDefect("issues.store.sourceRef"),
          SchemaError: persistenceDefect("issues.store.sourceRef"),
        }),
        Effect.flatMap(([row]) =>
          row === undefined
            ? Effect.fail(new SourceNotFound())
            : Effect.succeed(row)
        )
      ),

    syncState: ({ connectionId }) =>
      d1`SELECT last_synced_at, sync_cursor FROM connection WHERE id = ${connectionId}`.pipe(
        Effect.flatMap(decodeState),
        Effect.map(([row]) => ({
          lastSyncedAt: parseTime(row?.lastSyncedAt ?? null),
          since: Option.map(
            Option.flatMap(Option.fromNullishOr(row?.syncCursor), decodeCursor),
            (cursor) => cursor.since
          ),
        })),
        Effect.catchTags({
          SqlError: persistenceDefect("issues.store.syncState"),
          SchemaError: persistenceDefect("issues.store.syncState"),
        })
      ),

    markSynced: ({ connectionId, since }) =>
      Effect.gen(function* () {
        const now = DateTime.formatIso(yield* DateTime.now);

        const cursor = Option.match(since, {
          onNone: () => null,
          onSome: (value) => encodeCursor({ since: value }),
        });

        yield* d1`UPDATE connection SET last_synced_at = ${now},
            sync_cursor = COALESCE(${cursor}, sync_cursor), updated_at = ${now}
          WHERE id = ${connectionId}`;
      }).pipe(
        Effect.catchTag(
          "SqlError",
          persistenceDefect("issues.store.markSynced")
        )
      ),

    tracked: ({ connectionId }) =>
      d1<{ externalId: string }>`SELECT external_id FROM issue
          WHERE connection_id = ${connectionId} AND assigned_to_me = 1 AND removed = 0
            AND status_category IN ('backlog', 'todo', 'in_progress')
          ORDER BY external_updated_at DESC LIMIT ${TRACKED_LIMIT}`.pipe(
        Effect.map((rows) => rows.map((row) => row.externalId)),
        Effect.catchTag("SqlError", persistenceDefect("issues.store.tracked"))
      ),

    sources: ({ connectionId }) =>
      d1<{
        id: SourceId;
        externalId: string;
      }>`SELECT id, external_id FROM source
          WHERE connection_id = ${connectionId}`.pipe(
        Effect.map(
          (rows) => new Map(rows.map((row) => [row.externalId, row.id]))
        ),
        Effect.catchTag("SqlError", persistenceDefect("issues.store.sources"))
      ),

    upsertChanged: ({ connectionId, identityExternalId, sources, issues }) =>
      Effect.gen(function* () {
        if (issues.length === 0) {
          return 0;
        }

        const known = yield* d1<{
          externalId: string;
          externalUpdatedAt: string;
        }>`SELECT external_id, external_updated_at FROM issue
            WHERE connection_id = ${connectionId}
              AND external_id IN ${d1.in(issues.map((issue) => issue.externalId))}`;

        const stored = new Map(
          known.map((row) => [row.externalId, row.externalUpdatedAt])
        );

        const now = DateTime.formatIso(yield* DateTime.now);
        let changed = 0;

        for (const issue of issues) {
          const updatedAt = DateTime.formatIso(issue.updatedAt);
          const sourceId = sources.get(issue.sourceExternalId);

          if (
            stored.get(issue.externalId) === updatedAt ||
            sourceId === undefined
          ) {
            continue;
          }

          const assignedToMe = Option.contains(
            issue.assigneeExternalId,
            identityExternalId
          );

          const row = {
            sourceId,
            key: issue.key,
            title: issue.title,
            url: issue.url,
            statusExternalId: issue.status.externalId,
            statusName: issue.status.name,
            statusCategory: issue.status.category,
            statusPosition: issue.status.position,
            assigneeExternalId: Option.getOrNull(issue.assigneeExternalId),
            assignedToMe: assignedToMe ? 1 : 0,
            priority: Option.getOrNull(issue.priority),
            dueOn: Option.getOrNull(issue.dueOn),
            externalUpdatedAt: updatedAt,
            syncedAt: now,
            removed: issue.gone || !assignedToMe ? 1 : 0,
          };

          yield* d1`INSERT INTO issue ${d1.insert({
            id: IssueId.make(yield* random.uuidV4()),
            connectionId,
            externalId: issue.externalId,
            ...row,
          })} ON CONFLICT (connection_id, external_id) DO UPDATE SET ${d1.update(row, [])}`;
          changed += 1;
        }

        return changed;
      }).pipe(
        Effect.catchTag(
          "SqlError",
          persistenceDefect("issues.store.upsertChanged")
        )
      ),
  });
});

export const layer = Layer.effect(Store, make);
