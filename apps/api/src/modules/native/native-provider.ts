import { D1Client } from "@effect/sql-d1";
import {
  PersistenceError,
  ProviderForbidden,
  ProviderNotFound,
  Timestamp,
} from "@padukan/domain";
import type {
  Provider,
  ProviderConnection,
  ProviderIssue,
  ProviderStatus,
} from "@padukan/providers";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import type { SqlError } from "effect/sql";

/** The one list every User has. Its external id never changes. */
export const LIST = {
  externalId: "personal",
  kind: "list",
  name: "Personal",
  key: "P",
} as const;

export const TODO: ProviderStatus = {
  externalId: "todo",
  name: "Todo",
  category: "todo",
  position: 0,
};

export const DONE: ProviderStatus = {
  externalId: "done",
  name: "Done",
  category: "done",
  position: 1,
};

/** Issues per page of a pull, as the other Providers read them. */
export const PAGE_SIZE = 50;

const NativeIssueRow = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  number: Schema.Finite,
  title: Schema.String,
  done: Schema.Finite,
  assigned: Schema.Finite,
  updatedAt: Timestamp,
});

type NativeIssueRow = typeof NativeIssueRow.Type;

const NativeCommentRow = Schema.Struct({
  id: Schema.String,
  body: Schema.String,
  authorName: Schema.String,
  createdAt: Timestamp,
});

const ISSUE_COLUMNS = "id, user_id, number, title, done, assigned, updated_at";

const toIssue = (row: NativeIssueRow): ProviderIssue => ({
  externalId: row.id,
  sourceExternalId: LIST.externalId,
  key: `${LIST.key}-${row.number}`,
  title: row.title,
  url: Option.none(),
  status: row.done === 1 ? DONE : TODO,
  assigneeExternalId:
    row.assigned === 1 ? Option.some(row.userId) : Option.none(),
  priority: Option.none(),
  dueOn: Option.none(),
  updatedAt: row.updatedAt,
  gone: false,
  // Only the User writes Native Comments, so they never mark it unread.
  latestComment: Option.none(),
  // Native Issues have no relations: nothing blocks them, none has sub-issues.
  relations: Option.some({ blockedBy: 0, subIssues: Option.none() }),
});

const persistenceDefect =
  (op: string) =>
  (e: SqlError.SqlError | Schema.SchemaError): Effect.Effect<never> =>
    Effect.die(PersistenceError.make({ op, cause: e }));

/** Native has no sign-in: its Connection is made for every User. */
const noSignIn = () => Effect.fail(new ProviderForbidden());

/**
 * Padukan's own tracker, behind the same Provider interface as Linear and
 * GitHub (ADR 0003). Its Issues live in `native_issue`, owned by the User
 * that `externalAccountId` names; `issue` holds the copy sync writes.
 */
export class NativeProvider extends Context.Service<NativeProvider, Provider>()(
  "@api/native/NativeProvider"
) {}

export const make = Effect.gen(function* () {
  const d1 = yield* D1Client.D1Client;
  const random = yield* SecureRandom.SecureRandom;
  const decodeIssues = Schema.decodeUnknownEffect(Schema.Array(NativeIssueRow));

  const decodeComments = Schema.decodeUnknownEffect(
    Schema.Array(NativeCommentRow)
  );

  const now = Effect.map(DateTime.now, DateTime.formatIso);

  /** The one Issue the change returned, or ProviderNotFound. */
  const single = (rows: readonly NativeIssueRow[]) =>
    rows[0] === undefined
      ? Effect.fail(new ProviderNotFound())
      : Effect.succeed(toIssue(rows[0]));

  const update = (
    op: string,
    connection: ProviderConnection,
    id: string,
    set: { readonly done?: number; readonly assigned?: number }
  ) =>
    Effect.gen(function* () {
      const at = yield* now;

      // A change is always stamped after the one before, even in the same
      // millisecond, so a pull `since` the last change still finds it.
      return yield* d1`UPDATE native_issue
          SET ${d1.update(set, [])},
            updated_at = max(${at},
              strftime('%Y-%m-%dT%H:%M:%fZ', updated_at, '+0.001 seconds'))
          WHERE id = ${id} AND user_id = ${connection.externalAccountId}
          RETURNING ${d1.literal(ISSUE_COLUMNS)}`.pipe(
        Effect.flatMap(decodeIssues)
      );
    }).pipe(
      Effect.catchTags({
        SqlError: persistenceDefect(op),
        SchemaError: persistenceDefect(op),
      }),
      Effect.flatMap(single)
    );

  const provider: Provider = {
    id: "native",
    capabilities: { comments: true, create: true, statusModel: "openClosed" },
    installUrl: Option.none(),

    authorizeUrl: () => Effect.die(new Error("Native has no sign-in to start")),
    exchangeCode: noSignIn,
    refresh: noSignIn,
    discover: noSignIn,
    identity: noSignIn,

    listSources: () =>
      Effect.succeed([
        {
          externalId: LIST.externalId,
          kind: LIST.kind,
          name: LIST.name,
          key: Option.some(LIST.key),
        },
      ]),

    pull: (connection, request) =>
      Effect.gen(function* () {
        const offset = Option.match(request.page, {
          onNone: () => 0,
          onSome: (page) => Math.trunc(Number(page)) || 0,
        });

        // The first pull skips finished Issues, as the other Providers do.
        const changed = Option.match(request.since, {
          onNone: () => d1`done = 0`,
          onSome: (since) => d1`updated_at > ${DateTime.formatIso(since)}`,
        });

        // The list is the only Source. Unfollowed, only the Issues assigned
        // to the Identity count, and the tracked ones come back to leave.
        let scope = d1`assigned = 1`;

        if (request.followed.includes(LIST.externalId)) {
          scope = d1`1 = 1`;
        } else if (request.tracked.length > 0) {
          scope = d1`(assigned = 1 OR id IN ${d1.in(request.tracked)})`;
        }

        // One more than a page tells whether another page follows.
        const rows = yield* d1`SELECT ${d1.literal(ISSUE_COLUMNS)}
            FROM native_issue
            WHERE user_id = ${connection.externalAccountId}
              AND ${changed} AND ${scope}
            ORDER BY updated_at, id
            LIMIT ${PAGE_SIZE + 1} OFFSET ${offset}`.pipe(
          Effect.flatMap(decodeIssues)
        );

        return {
          issues: rows.slice(0, PAGE_SIZE).map(toIssue),
          // Only the User writes in the Native tracker, so nothing mentions them.
          mentioned: [],
          nextPage:
            rows.length > PAGE_SIZE
              ? Option.some(String(offset + PAGE_SIZE))
              : Option.none(),
        };
      }).pipe(
        Effect.catchTags({
          SqlError: persistenceDefect("native.pull"),
          SchemaError: persistenceDefect("native.pull"),
        })
      ),

    get: (connection, issueExternalId) =>
      d1`SELECT ${d1.literal(ISSUE_COLUMNS)} FROM native_issue
          WHERE id = ${issueExternalId} AND user_id = ${connection.externalAccountId}`.pipe(
        Effect.flatMap(decodeIssues),
        Effect.catchTags({
          SqlError: persistenceDefect("native.get"),
          SchemaError: persistenceDefect("native.get"),
        }),
        Effect.flatMap(single)
      ),

    statusOptions: () => Effect.succeed([TODO, DONE]),

    detail: (connection, issueExternalId) =>
      Effect.gen(function* () {
        const [found] = yield* d1<{ notes: string | null }>`
          SELECT notes FROM native_issue
          WHERE id = ${issueExternalId} AND user_id = ${connection.externalAccountId}`;

        if (found === undefined) {
          return yield* new ProviderNotFound();
        }

        const comments = yield* d1`SELECT c.id, c.body, u.name AS author_name,
              c.created_at
            FROM native_comment c
            JOIN native_issue i ON i.id = c.native_issue_id
            JOIN users u ON u.id = i.user_id
            WHERE c.native_issue_id = ${issueExternalId}
            ORDER BY c.created_at, c.rowid`.pipe(
          Effect.flatMap(decodeComments)
        );

        return {
          description: Option.fromNullOr(found.notes),
          comments: comments.map((comment) => ({
            externalId: comment.id,
            body: comment.body,
            authorName: comment.authorName,
            createdAt: comment.createdAt,
          })),
        };
      }).pipe(
        Effect.catchTags({
          SqlError: persistenceDefect("native.detail"),
          SchemaError: persistenceDefect("native.detail"),
        })
      ),

    setStatus: (connection, issueExternalId, statusExternalId) => {
      if (
        statusExternalId !== TODO.externalId &&
        statusExternalId !== DONE.externalId
      ) {
        return Effect.fail(new ProviderNotFound());
      }

      return update("native.setStatus", connection, issueExternalId, {
        done: statusExternalId === DONE.externalId ? 1 : 0,
      });
    },

    setAssignee: (connection, issueExternalId, to) =>
      update("native.setAssignee", connection, issueExternalId, {
        assigned: to === "identity" ? 1 : 0,
      }),

    addComment: (connection, issueExternalId, body) =>
      Effect.gen(function* () {
        const id = yield* random.uuidV4();
        const at = yield* now;

        // Written only if the Issue is the User's.
        const rows =
          yield* d1`INSERT INTO native_comment (id, native_issue_id, body, created_at)
            SELECT ${id}, i.id, ${body}, ${at} FROM native_issue i
            WHERE i.id = ${issueExternalId} AND i.user_id = ${connection.externalAccountId}
            RETURNING id`;

        if (rows.length === 0) {
          return yield* new ProviderNotFound();
        }

        const [author] = yield* d1<{ name: string }>`
          SELECT name FROM users WHERE id = ${connection.externalAccountId}`;

        return {
          externalId: id,
          body,
          authorName: author?.name ?? "",
          createdAt: yield* DateTime.now,
        };
      }).pipe(
        Effect.catchTag("SqlError", persistenceDefect("native.addComment"))
      ),

    createIssue: (connection, sourceExternalId, input) =>
      Effect.gen(function* () {
        if (sourceExternalId !== LIST.externalId) {
          return yield* new ProviderNotFound();
        }

        const id = yield* random.uuidV4();
        const at = yield* now;
        const userId = connection.externalAccountId;

        // The next number of this User's list, read and written in one statement.
        const rows = yield* d1`INSERT INTO native_issue
              (id, user_id, number, title, notes, done, assigned, created_at, updated_at)
            SELECT ${id}, ${userId}, COALESCE(MAX(number), 0) + 1, ${input.title},
              ${Option.getOrNull(input.description)}, 0, 1, ${at}, ${at}
            FROM native_issue WHERE user_id = ${userId}
            RETURNING ${d1.literal(ISSUE_COLUMNS)}`.pipe(
          Effect.flatMap(decodeIssues)
        );

        return yield* single(rows);
      }).pipe(
        Effect.catchTags({
          SqlError: persistenceDefect("native.createIssue"),
          SchemaError: persistenceDefect("native.createIssue"),
        })
      ),
  };

  return NativeProvider.of(provider);
});

export const layer = Layer.effect(NativeProvider, make);
