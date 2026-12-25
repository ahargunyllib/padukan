import { D1Client } from "@effect/sql-d1";
import type { IssueView } from "@padukan/api";
import type {
  Assignee,
  NotificationReason,
  Snooze,
  UserId,
  Source,
} from "@padukan/domain";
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
import { chunksOf } from "effect/Array";
import { SecureRandom } from "effect/crypto";
import type { SqlError } from "effect/sql";

/** One `issue` row, flat as D1 returns it. */
export const IssueRow = Schema.Struct({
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
  assigneeExternalId: Schema.NullOr(Schema.String),
  assignedToMe: Schema.Finite,
  priority: Schema.NullOr(Schema.Finite),
  dueOn: Schema.NullOr(Schema.String),
  externalUpdatedAt: Schema.String,
  unread: Schema.Finite,
  snoozed: Schema.Finite,
  snoozedUntil: Schema.NullOr(Schema.String),
  staleSince: Schema.NullOr(Schema.String),
  agentChanged: Schema.Finite,
  blockedBy: Schema.Finite,
  subIssuesClosed: Schema.NullOr(Schema.Finite),
  subIssuesTotal: Schema.NullOr(Schema.Finite),
});

type IssueRow = typeof IssueRow.Type;

const assigneeOf = (row: IssueRow): Assignee => {
  if (row.assignedToMe === 1) {
    return "identity";
  }

  return row.assigneeExternalId === null ? "nobody" : "someone";
};

const decodeIssue = Schema.decodeUnknownEffect(Issue);

/**
 * `issue.url` is NOT NULL and migrations are append-only, so an Issue with
 * no page in its Provider (Native) keeps an empty string there.
 */
const NO_URL = "";

export const toIssue = (row: IssueRow) =>
  decodeIssue({
    id: row.id,
    connectionId: row.connectionId,
    sourceId: row.sourceId,
    sourceName: row.sourceName,
    key: row.key,
    title: row.title,
    url: row.url === NO_URL ? null : row.url,
    status: {
      externalId: row.statusExternalId,
      name: row.statusName,
      category: row.statusCategory,
      position: row.statusPosition,
    },
    assignee: assigneeOf(row),
    priority: row.priority,
    dueOn: row.dueOn,
    updatedAt: row.externalUpdatedAt,
    unread: row.unread === 1,
    snooze: row.snoozed === 1 ? { until: row.snoozedUntil } : null,
    staleSince: row.staleSince,
    changedByAgent: row.agentChanged === 1,
    blockedBy: row.blockedBy,
    subIssues:
      row.subIssuesClosed === null || row.subIssuesTotal === null
        ? null
        : { closed: row.subIssuesClosed, total: row.subIssuesTotal },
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
  followed: Schema.Finite,
});

type SourceRow = typeof SourceRow.Type;

const toSource = (row: SourceRow): Source => ({
  ...row,
  key: Option.fromNullOr(row.key),
  followed: row.followed === 1,
});

/** What sync needs to know about one Source. */
export interface SyncSource {
  readonly id: SourceId;
  readonly followed: boolean;
}

/**
 * A Snooze that hasn't ended: no date, or a date still ahead (ADR 0013).
 * `snoozed_until` is written by `DateTime.formatIso`, which this matches, so
 * the strings compare in time order.
 */
export const SNOOZED = `(i.snoozed = 1 AND (i.snoozed_until IS NULL
  OR i.snoozed_until > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')))`;

/**
 * A date Snooze whose date has passed. Its Issue reads as unread until the
 * User reads it, which clears the Snooze (ADR 0013).
 */
const SNOOZE_ENDED = `(i.snoozed = 1 AND i.snoozed_until IS NOT NULL
  AND i.snoozed_until <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

/** Unread: someone else changed it (ADR 0012), or its Snooze just ended. */
const UNREAD = `(i.unread = 1 OR ${SNOOZE_ENDED})`;

/**
 * Waiting on the User (ADR 0014): someone else wrote the newest Comment of
 * an Issue assigned to the Identity, or an Issue mentions the Identity and
 * the User hasn't commented since.
 */
export const NEEDS_REPLY = `(i.last_comment_mine = 0 AND (i.mentioned = 1
  OR (i.assigned_to_me = 1 AND i.last_comment_at IS NOT NULL)))`;

/** How long a Status lasts before its Issue is stale (ADR 0016). */
export const STALE_DAYS = 14;

/**
 * When a stale Issue's Status last changed: a Todo or In Progress Issue
 * whose Status sync hasn't seen change for `STALE_DAYS` (ADR 0016).
 */
const STALE_SINCE = `CASE WHEN i.status_category IN ('todo', 'in_progress')
  AND i.status_changed_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-${STALE_DAYS} days')
  THEN i.status_changed_at END`;

/** The columns `IssueRow` reads, from `issue i` joined to `source s`. */
export const ISSUE_COLUMNS = `i.id, i.connection_id, i.source_id, s.name AS source_name, i.key,
  i.title, i.url, i.status_external_id, i.status_name, i.status_category,
  i.status_position, i.assignee_external_id, i.assigned_to_me, i.priority,
  i.due_on, i.external_updated_at, ${UNREAD} AS unread, ${SNOOZED} AS snoozed,
  i.snoozed_until, ${STALE_SINCE} AS stale_since,
  (i.unread = 1 AND i.agent_changed = 1) AS agent_changed, i.blocked_by,
  i.sub_issues_closed, i.sub_issues_total`;

/** Open means not Done and not Canceled. */
export const OPEN = `i.status_category IN ('backlog', 'todo', 'in_progress')`;

/** The Status Categories {@link OPEN} holds, for an Issue read from a Provider. */
const OPEN_CATEGORIES: ReadonlySet<StatusCategory> = new Set([
  "backlog",
  "todo",
  "in_progress",
]);

export interface StoreShape {
  /**
   * The open Issues of one View, across every Connection. `mine`: assigned to
   * the Identity. `unassigned`: in a Followed Source, assigned to nobody.
   * `source`: in `sourceId`, whoever owns them. These three leave snoozed
   * Issues out, and `snoozed` lists only those, soonest back first.
   * `needsReply`: the unsnoozed Issues waiting on the User's Comment,
   * newest Comment first. With `closed`, the View's Done and Canceled
   * Issues follow, the most recently updated first, at most
   * {@link CLOSED_LIMIT}.
   */
  readonly list: (input: {
    readonly userId: UserId;
    readonly view: IssueView;
    readonly sourceId: Option.Option<SourceId>;
    readonly closed?: boolean;
  }) => Effect.Effect<readonly Issue[], SourceNotFound>;
  /**
   * Issues across every Connection whose title or key holds every word of
   * `text`, best matches first: an exact key, then open ones, then the
   * Identity's, then the most recently updated. Done and Canceled Issues
   * are found too, as far as Padukan has kept them. At most
   * {@link SEARCH_LIMIT}.
   */
  readonly search: (input: {
    readonly userId: UserId;
    readonly text: string;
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
  /**
   * Follows or unfollows a Source. Following clears the Connection's sync
   * cursor, so the next sync pulls the Source's open Issues from the start.
   * Unfollowing drops its Issues that aren't assigned to the Identity.
   */
  readonly follow: (input: {
    readonly userId: UserId;
    readonly id: SourceId;
    readonly followed: boolean;
  }) => Effect.Effect<Source, SourceNotFound>;
  readonly syncState: (input: {
    readonly connectionId: ConnectionId;
  }) => Effect.Effect<SyncState>;
  readonly markSynced: (input: {
    readonly connectionId: ConnectionId;
    readonly since: Option.Option<DateTime.Utc>;
  }) => Effect.Effect<void>;
  /**
   * Open Issues held in scope, so a pull sees them leave it. Issues outside
   * the Followed Sources come first: a reassignment takes them out of scope.
   */
  readonly tracked: (input: {
    readonly connectionId: ConnectionId;
  }) => Effect.Effect<readonly string[]>;
  /** The Connection's Sources by the Provider's external id. */
  readonly sources: (input: {
    readonly connectionId: ConnectionId;
  }) => Effect.Effect<ReadonlyMap<string, SyncSource>>;
  /**
   * Writes the Issues whose `updatedAt`, scope or newest Comment changed,
   * in one batch, and returns how many. An Issue is in scope while it is
   * assigned to the Identity, sits in a Followed Source, or has mentioned
   * the Identity: `mentioned` says these Issues did (ADR 0014), and an
   * Issue stays mentioned once it has. Issues in an unknown Source are
   * skipped.
   *
   * With `markUnread`, an Issue whose Status or assignee changed, that has
   * a new Comment someone else wrote, or that came into scope, becomes
   * unread (ADR 0012) and its Snooze ends (ADR 0013). An Action's result
   * and a Connection's first pull leave both as they were. With
   * `markUnread`, it also returns the changes the User may want a
   * Notification for (ADR 0019).
   */
  readonly upsertChanged: (input: {
    readonly connectionId: ConnectionId;
    readonly identityExternalId: string;
    readonly sources: ReadonlyMap<string, SyncSource>;
    readonly issues: readonly ProviderIssue[];
    readonly markUnread: boolean;
    readonly mentioned?: boolean;
  }) => Effect.Effect<UpsertResult>;
  /**
   * Marks the User's Issues among `ids` read or unread. Ids of other Users'
   * Issues change nothing.
   */
  readonly markRead: (input: {
    readonly userId: UserId;
    readonly ids: readonly IssueId[];
    readonly unread: boolean;
  }) => Effect.Effect<void>;
  /**
   * Marks the User's Issue unread because an agent changed it through MCP
   * (ADR 0017). Reading it clears the mark.
   */
  readonly markAgentChanged: (input: {
    readonly userId: UserId;
    readonly id: IssueId;
  }) => Effect.Effect<void>;
  /**
   * Snoozes the User's Issues among `ids`, or with none brings them back.
   * Ids of other Users' Issues change nothing.
   */
  readonly snooze: (input: {
    readonly userId: UserId;
    readonly ids: readonly IssueId[];
    readonly snooze: Option.Option<Snooze>;
  }) => Effect.Effect<void>;
  /**
   * Records a Comment the Identity just wrote through Padukan as the
   * Issue's newest, so it needs no sync to count as seen.
   */
  readonly commented: (input: {
    readonly connectionId: ConnectionId;
    readonly externalId: string;
    readonly createdAt: DateTime.Utc;
  }) => Effect.Effect<void>;
}

export class Store extends Context.Service<Store, StoreShape>()(
  "@api/issues/store"
) {}

/** How many Issues one search returns: enough to pick from in the palette. */
export const SEARCH_LIMIT = 20;

/** Words past this are ignored, so a pasted paragraph stays one cheap query. */
const SEARCH_WORDS = 8;

/**
 * The words of a search, each as a `LIKE` pattern that finds it anywhere.
 * `%`, `_` and `\` match themselves, escaped with `\`.
 */
export const searchPatterns = (text: string): readonly string[] =>
  text
    .toLowerCase()
    .split(/\s+/u)
    .filter(Boolean)
    .slice(0, SEARCH_WORDS)
    .map((word) => `%${word.replaceAll(/[\\%_]/gu, (c) => `\\${c}`)}%`);

/**
 * How many Done and Canceled Issues one View lists. A busy Source closes
 * Issues every day, and each one stays in D1, so the list keeps the most
 * recent ones and the response stays small.
 */
export const CLOSED_LIMIT = 100;

/** Kept under D1's 100 bound parameters per query. */
export const TRACKED_LIMIT = 90;

/**
 * External ids one lookup binds. A pulled page has no cap (GitHub merges
 * assigned, followed and tracked Issues), so the lookup runs in chunks
 * under D1's 100 bound parameters.
 */
export const LOOKUP_LIMIT = 90;

export const persistenceDefect =
  (op: string) =>
  (e: SqlError.SqlError | Schema.SchemaError): Effect.Effect<never> =>
    Effect.die(PersistenceError.make({ op, cause: e }));

/**
 * An Issue sync saw change in a way the User may want a Notification for
 * (ADR 0019), with every reason that applies, most specific first.
 */
export interface IssueChange {
  readonly issueId: IssueId;
  readonly sourceId: SourceId;
  readonly key: string;
  readonly title: string;
  readonly reasons: readonly NotificationReason[];
}

export interface UpsertResult {
  /** How many rows were written. */
  readonly written: number;
  /** Only with `markUnread`: an Action's own change notifies no one. */
  readonly changes: readonly IssueChange[];
}

/** What `upsertChanged` reads back for an Issue it already holds. */
interface StoredIssue {
  readonly id: IssueId;
  readonly externalId: string;
  readonly externalUpdatedAt: string;
  readonly removed: number;
  readonly title: string;
  readonly statusExternalId: string;
  readonly assigneeExternalId: string | null;
  readonly unread: number;
  readonly changedAt: string | null;
  readonly lastCommentAt: string | null;
  readonly lastCommentMine: number;
  readonly snoozed: number;
  readonly snoozedUntil: string | null;
  readonly mentioned: number;
  readonly statusChangedAt: string | null;
  readonly agentChanged: number;
  readonly blockedBy: number;
  readonly subIssuesClosed: number | null;
  readonly subIssuesTotal: number | null;
}

type NewestComment = ReturnType<typeof newestComment>;

/**
 * The newest Comment to store: the pulled one when it is newer than the
 * stored one, else the stored one. A Provider that didn't read Comments
 * changes nothing.
 */
const newestComment = (
  before: StoredIssue | undefined,
  issue: ProviderIssue
) => {
  const kept = {
    at: before?.lastCommentAt ?? null,
    mine: before?.lastCommentMine ?? 0,
    isNew: false,
  };

  return Option.match(issue.latestComment, {
    onNone: () => kept,
    onSome: (latest) => {
      const at = DateTime.formatIso(latest.createdAt);

      return kept.at !== null && at <= kept.at
        ? kept
        : { at, mine: latest.byIdentity ? 1 : 0, isNew: true };
    },
  });
};

/**
 * The relations to store (ADR 0018): the pulled ones, or the stored ones
 * when the Provider didn't read them.
 */
const relationsOf = (before: StoredIssue | undefined, issue: ProviderIssue) =>
  Option.match(issue.relations, {
    onNone: () => ({
      blockedBy: before?.blockedBy ?? 0,
      subIssuesClosed: before?.subIssuesClosed ?? null,
      subIssuesTotal: before?.subIssuesTotal ?? null,
    }),
    onSome: (relations) => ({
      blockedBy: relations.blockedBy,
      subIssuesClosed: Option.getOrNull(
        Option.map(relations.subIssues, (progress) => progress.closed)
      ),
      subIssuesTotal: Option.getOrNull(
        Option.map(relations.subIssues, (progress) => progress.total)
      ),
    }),
  });

type Relations = ReturnType<typeof relationsOf>;

/** What an upsert writes about an Issue beyond the Provider's own fields. */
interface NextState {
  readonly removed: boolean;
  readonly assignee: string | null;
  readonly comment: NewestComment;
  readonly mentioned: number;
  readonly relations: Relations;
}

/**
 * Whether an Issue is the User's to see: assigned to the Identity, in a
 * Followed Source, or mentioning the Identity, now or before (ADR 0014).
 */
const scopeOf = (
  issue: ProviderIssue,
  options: {
    readonly before: StoredIssue | undefined;
    readonly assignedToMe: boolean;
    readonly followed: boolean;
    readonly mentioned: boolean;
  }
) => {
  const mentioned = options.mentioned || options.before?.mentioned === 1;

  return {
    removed:
      issue.gone || !(options.assignedToMe || options.followed || mentioned),
    mentioned: mentioned ? 1 : 0,
  };
};

const sameRelations = (before: StoredIssue, relations: Relations) =>
  before.blockedBy === relations.blockedBy &&
  before.subIssuesClosed === relations.subIssuesClosed &&
  before.subIssuesTotal === relations.subIssuesTotal;

/**
 * Unchanged in the Provider and still in (or out of) scope. Two changes
 * can share an `updatedAt` (GitHub's has whole seconds), so what an
 * Action changes is compared too.
 */
const isUnchanged = (
  before: StoredIssue | undefined,
  issue: ProviderIssue,
  next: NextState
) =>
  before !== undefined &&
  before.externalUpdatedAt === DateTime.formatIso(issue.updatedAt) &&
  before.removed === (next.removed ? 1 : 0) &&
  before.title === issue.title &&
  before.statusExternalId === issue.status.externalId &&
  before.assigneeExternalId === next.assignee &&
  before.mentioned === next.mentioned &&
  sameRelations(before, next.relations) &&
  !next.comment.isNew;

/**
 * Someone else changed the Issue, or it came into scope (ADR 0012): its
 * Status, its assignee or a newer Comment that isn't the User's.
 */
const changedByOthers = (
  before: StoredIssue | undefined,
  issue: ProviderIssue,
  next: NextState
) =>
  !next.removed &&
  (before === undefined ||
    before.removed === 1 ||
    before.statusExternalId !== issue.status.externalId ||
    before.assigneeExternalId !== next.assignee ||
    (next.comment.isNew && next.comment.mine === 0));

/**
 * When the Status last changed (ADR 0016): now when sync sees it change.
 * An Issue seen for the first time counts from its last update in the
 * Provider, which is never earlier than its last Status change.
 */
const statusChangedAt = (
  before: StoredIssue | undefined,
  issue: ProviderIssue,
  now: string
) => {
  if (before === undefined) {
    return DateTime.formatIso(issue.updatedAt);
  }

  return before.statusExternalId === issue.status.externalId
    ? (before.statusChangedAt ?? now)
    : now;
};

/**
 * The read state and Snooze to write: a change by someone else marks the
 * Issue unread, ends its Snooze and drops an agent's mark (ADRs 0012, 0013
 * and 0017); else they stay.
 */
const ownState = (
  before: StoredIssue | undefined,
  changed: boolean,
  now: string
) =>
  changed
    ? {
        unread: 1,
        changedAt: now,
        snoozed: 0,
        snoozedUntil: null,
        agentChanged: 0,
      }
    : {
        unread: before?.unread ?? 0,
        agentChanged: before?.agentChanged ?? 0,
        changedAt: before?.changedAt ?? null,
        snoozed: before?.snoozed ?? 0,
        snoozedUntil: before?.snoozedUntil ?? null,
      };

/**
 * Why the User may want to hear about a change by someone else (ADR 0019).
 * `mentionedNow`: the pull read the Issue as one that mentions the Identity.
 */
const reasonsOf = (
  before: StoredIssue | undefined,
  next: NextState,
  options: {
    readonly identityExternalId: string;
    readonly assignedToMe: boolean;
    readonly mentionedNow: boolean;
    readonly changed: boolean;
    readonly now: string;
  }
): NotificationReason[] => {
  const reasons: NotificationReason[] = [];
  const theirComment = next.comment.isNew && next.comment.mine === 0;
  const newlyMentioned = options.mentionedNow && before?.mentioned !== 1;

  if (
    (theirComment && (options.assignedToMe || next.mentioned === 1)) ||
    (newlyMentioned && next.comment.mine === 0)
  ) {
    reasons.push("needsReply");
  }

  if (
    options.assignedToMe &&
    (before === undefined ||
      before.removed === 1 ||
      before.assigneeExternalId !== options.identityExternalId)
  ) {
    reasons.push("assigned");
  }

  // A Snooze whose date already passed ended then; the cron told of it.
  const snoozeRunning =
    before?.snoozed === 1 &&
    (before.snoozedUntil === null || before.snoozedUntil > options.now);

  if (options.changed && snoozeRunning) {
    reasons.push("snoozeEnded");
  }

  if (options.changed && options.assignedToMe) {
    reasons.push("changed");
  }

  return reasons;
};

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
    list: ({ userId, view, sourceId, closed = false }) =>
      Effect.gen(function* () {
        let scope = d1`i.assigned_to_me = 1 AND NOT ${d1.literal(SNOOZED)}`;
        let order = d1`i.status_position, i.external_updated_at DESC`;

        if (view === "snoozed") {
          scope = d1`${d1.literal(SNOOZED)}`;
          order = d1`i.snoozed_until IS NULL, i.snoozed_until, i.external_updated_at DESC`;
        }

        if (view === "needsReply") {
          scope = d1`${d1.literal(NEEDS_REPLY)} AND NOT ${d1.literal(SNOOZED)}`;
          order = d1`COALESCE(i.last_comment_at, i.external_updated_at) DESC`;
        }

        if (view === "unassigned") {
          scope = d1`s.followed = 1 AND i.assignee_external_id IS NULL
            AND NOT ${d1.literal(SNOOZED)}`;
        }

        if (view === "source") {
          if (Option.isNone(sourceId)) {
            return yield* new SourceNotFound();
          }

          scope = d1`i.source_id = ${sourceId.value}
            AND NOT ${d1.literal(SNOOZED)}`;
        }

        const rows = yield* d1`SELECT ${d1.literal(ISSUE_COLUMNS)}
            FROM issue i
            JOIN connection c ON c.id = i.connection_id
            JOIN source s ON s.id = i.source_id
            WHERE c.user_id = ${userId} AND i.removed = 0
              AND ${d1.literal(OPEN)} AND ${scope}
            ORDER BY ${order}`.pipe(Effect.flatMap(decodeRows));

        const closedRows = closed
          ? yield* d1`SELECT ${d1.literal(ISSUE_COLUMNS)}
              FROM issue i
              JOIN connection c ON c.id = i.connection_id
              JOIN source s ON s.id = i.source_id
              WHERE c.user_id = ${userId} AND i.removed = 0
                AND NOT ${d1.literal(OPEN)} AND ${scope}
              ORDER BY i.external_updated_at DESC
              LIMIT ${CLOSED_LIMIT}`.pipe(Effect.flatMap(decodeRows))
          : [];

        return yield* Effect.forEach([...rows, ...closedRows], toIssue);
      }).pipe(
        Effect.catchTags({
          SqlError: persistenceDefect("issues.store.list"),
          SchemaError: persistenceDefect("issues.store.list"),
        })
      ),

    search: ({ userId, text }) =>
      Effect.gen(function* () {
        const patterns = searchPatterns(text);

        if (patterns.length === 0) {
          return [];
        }

        // SQLite's LIKE ignores ASCII case, so only the patterns are lowered.
        const words = d1.and(
          patterns.map(
            (pattern) =>
              d1`(i.title LIKE ${pattern} ESCAPE '\\' OR i.key LIKE ${pattern} ESCAPE '\\')`
          )
        );

        const rows = yield* d1`SELECT ${d1.literal(ISSUE_COLUMNS)}
            FROM issue i
            JOIN connection c ON c.id = i.connection_id
            JOIN source s ON s.id = i.source_id
            WHERE c.user_id = ${userId} AND i.removed = 0 AND ${words}
            ORDER BY lower(i.key) = ${text.trim().toLowerCase()} DESC,
              ${d1.literal(OPEN)} DESC, i.assigned_to_me DESC,
              i.external_updated_at DESC
            LIMIT ${SEARCH_LIMIT}`.pipe(Effect.flatMap(decodeRows));

        return yield* Effect.forEach(rows, toIssue);
      }).pipe(
        Effect.catchTags({
          SqlError: persistenceDefect("issues.store.search"),
          SchemaError: persistenceDefect("issues.store.search"),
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
      d1`SELECT s.id, s.connection_id, s.name, s.key, s.followed FROM source s
          JOIN connection c ON c.id = s.connection_id
          WHERE c.user_id = ${userId}
          ORDER BY c.created_at, s.name`.pipe(
        Effect.flatMap(decodeSources),
        Effect.map((rows) => rows.map(toSource)),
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

    follow: ({ userId, id, followed }) =>
      Effect.gen(function* () {
        const [found] =
          yield* d1`SELECT s.id, s.connection_id, s.name, s.key, s.followed
            FROM source s JOIN connection c ON c.id = s.connection_id
            WHERE s.id = ${id} AND c.user_id = ${userId}`.pipe(
            Effect.flatMap(decodeSources)
          );

        if (found === undefined) {
          return yield* new SourceNotFound();
        }

        if ((found.followed === 1) === followed) {
          return toSource(found);
        }

        const now = DateTime.formatIso(yield* DateTime.now);
        const mark = d1`UPDATE source SET followed = ${followed ? 1 : 0} WHERE id = ${id}`;

        yield* followed
          ? d1.batch([
              mark,
              d1`UPDATE connection SET sync_cursor = NULL, last_synced_at = NULL,
                  updated_at = ${now} WHERE id = ${found.connectionId}`,
            ])
          : d1.batch([
              mark,
              d1`UPDATE issue SET removed = 1, synced_at = ${now}
                  WHERE source_id = ${id} AND assigned_to_me = 0 AND mentioned = 0
                    AND removed = 0`,
            ]);

        return toSource({ ...found, followed: followed ? 1 : 0 });
      }).pipe(
        Effect.catchTags({
          SqlError: persistenceDefect("issues.store.follow"),
          SchemaError: persistenceDefect("issues.store.follow"),
        })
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
      d1<{ externalId: string }>`SELECT i.external_id FROM issue i
          JOIN source s ON s.id = i.source_id
          WHERE i.connection_id = ${connectionId} AND i.removed = 0
            AND ${d1.literal(OPEN)}
          ORDER BY s.followed, i.external_updated_at DESC
          LIMIT ${TRACKED_LIMIT}`.pipe(
        Effect.map((rows) => rows.map((row) => row.externalId)),
        Effect.catchTag("SqlError", persistenceDefect("issues.store.tracked"))
      ),

    sources: ({ connectionId }) =>
      d1<{
        id: SourceId;
        externalId: string;
        followed: number;
      }>`SELECT id, external_id, followed FROM source
          WHERE connection_id = ${connectionId}`.pipe(
        Effect.map(
          (rows) =>
            new Map(
              rows.map((row) => [
                row.externalId,
                { id: row.id, followed: row.followed === 1 },
              ])
            )
        ),
        Effect.catchTag("SqlError", persistenceDefect("issues.store.sources"))
      ),

    upsertChanged: ({
      connectionId,
      identityExternalId,
      sources,
      issues,
      markUnread,
      mentioned = false,
    }) =>
      Effect.gen(function* () {
        if (issues.length === 0) {
          return { written: 0, changes: [] };
        }

        const known = yield* Effect.forEach(
          chunksOf(
            issues.map((issue) => issue.externalId),
            LOOKUP_LIMIT
          ),
          (externalIds) =>
            d1<StoredIssue>`SELECT id, external_id, external_updated_at, removed, title,
                status_external_id, assignee_external_id, unread, changed_at,
                last_comment_at, last_comment_mine, snoozed, snoozed_until,
                mentioned, status_changed_at, agent_changed, blocked_by,
                sub_issues_closed, sub_issues_total
              FROM issue
              WHERE connection_id = ${connectionId}
                AND external_id IN ${d1.in(externalIds)}`
        );

        const stored = new Map(
          known.flat().map((row) => [row.externalId, row])
        );

        const now = DateTime.formatIso(yield* DateTime.now);
        const writes = [];
        const changes: IssueChange[] = [];

        for (const issue of issues) {
          const updatedAt = DateTime.formatIso(issue.updatedAt);
          const source = sources.get(issue.sourceExternalId);

          if (source === undefined) {
            continue;
          }

          const assignedToMe = Option.contains(
            issue.assigneeExternalId,
            identityExternalId
          );

          const before = stored.get(issue.externalId);

          const scope = scopeOf(issue, {
            before,
            assignedToMe,
            followed: source.followed,
            mentioned,
          });

          const assignee = Option.getOrNull(issue.assigneeExternalId);
          const comment = newestComment(before, issue);
          const relations = relationsOf(before, issue);
          const next = { ...scope, assignee, comment, relations };

          if (isUnchanged(before, issue, next)) {
            continue;
          }

          // An Issue that comes into scope already Done or Canceled is
          // finished work, such as one sync reads back from the last 90
          // days: it is stored read, and nobody is told.
          const tells =
            markUnread &&
            (OPEN_CATEGORIES.has(issue.status.category) ||
              (before !== undefined && before.removed === 0));

          const changed = tells && changedByOthers(before, issue, next);
          const id = before?.id ?? IssueId.make(yield* random.uuidV4());

          const reasons =
            tells && !scope.removed
              ? reasonsOf(before, next, {
                  identityExternalId,
                  assignedToMe,
                  mentionedNow: mentioned,
                  changed,
                  now,
                })
              : [];

          if (reasons.length > 0) {
            changes.push({
              issueId: id,
              sourceId: source.id,
              key: issue.key,
              title: issue.title,
              reasons,
            });
          }

          const row = {
            sourceId: source.id,
            key: issue.key,
            title: issue.title,
            url: Option.getOrElse(issue.url, () => NO_URL),
            statusExternalId: issue.status.externalId,
            statusName: issue.status.name,
            statusCategory: issue.status.category,
            statusPosition: issue.status.position,
            assigneeExternalId: assignee,
            assignedToMe: assignedToMe ? 1 : 0,
            priority: Option.getOrNull(issue.priority),
            dueOn: Option.getOrNull(issue.dueOn),
            externalUpdatedAt: updatedAt,
            syncedAt: now,
            removed: scope.removed ? 1 : 0,
            mentioned: scope.mentioned,
            lastCommentAt: comment.at,
            lastCommentMine: comment.mine,
            statusChangedAt: statusChangedAt(before, issue, now),
            ...relations,
            ...ownState(before, changed, now),
          };

          writes.push(
            d1`INSERT INTO issue ${d1.insert({
              id,
              connectionId,
              externalId: issue.externalId,
              ...row,
            })} ON CONFLICT (connection_id, external_id) DO UPDATE SET ${d1.update(row, [])}`
          );
        }

        if (writes.length > 0) {
          yield* d1.batch(writes);
        }

        return { written: writes.length, changes };
      }).pipe(
        Effect.catchTag(
          "SqlError",
          persistenceDefect("issues.store.upsertChanged")
        )
      ),

    markRead: ({ userId, ids, unread }) =>
      d1`UPDATE issue AS i SET unread = ${unread ? 1 : 0}, agent_changed = 0,
            snoozed = CASE WHEN ${d1.literal(SNOOZE_ENDED)} THEN 0 ELSE snoozed END,
            snoozed_until = CASE WHEN ${d1.literal(SNOOZE_ENDED)} THEN NULL
              ELSE snoozed_until END
          WHERE id IN ${d1.in(ids)}
            AND connection_id IN (SELECT id FROM connection WHERE user_id = ${userId})`.pipe(
        Effect.asVoid,
        Effect.catchTag("SqlError", persistenceDefect("issues.store.markRead"))
      ),

    markAgentChanged: ({ userId, id }) =>
      d1`UPDATE issue SET unread = 1, agent_changed = 1
          WHERE id = ${id}
            AND connection_id IN (SELECT id FROM connection WHERE user_id = ${userId})`.pipe(
        Effect.asVoid,
        Effect.catchTag(
          "SqlError",
          persistenceDefect("issues.store.markAgentChanged")
        )
      ),

    snooze: ({ userId, ids, snooze }) =>
      d1`UPDATE issue SET snoozed = ${Option.isSome(snooze) ? 1 : 0},
            snoozed_until = ${Option.getOrNull(
              Option.flatMap(snooze, (value) =>
                Option.map(value.until, DateTime.formatIso)
              )
            )}
          WHERE id IN ${d1.in(ids)}
            AND connection_id IN (SELECT id FROM connection WHERE user_id = ${userId})`.pipe(
        Effect.asVoid,
        Effect.catchTag("SqlError", persistenceDefect("issues.store.snooze"))
      ),

    commented: ({ connectionId, externalId, createdAt }) =>
      Effect.gen(function* () {
        const at = DateTime.formatIso(createdAt);

        yield* d1`UPDATE issue SET last_comment_at = ${at}, last_comment_mine = 1
            WHERE connection_id = ${connectionId} AND external_id = ${externalId}
              AND (last_comment_at IS NULL OR last_comment_at <= ${at})`;
      }).pipe(
        Effect.catchTag("SqlError", persistenceDefect("issues.store.commented"))
      ),
  });
});

export const layer = Layer.effect(Store, make);
