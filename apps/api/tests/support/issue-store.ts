/// <reference types="node" />
import type { DatabaseSync } from "node:sqlite";

import { ConnectionId, IssueId, SourceId, UserId } from "@padukan/domain";
import type { ProviderIssue } from "@padukan/providers";
import { DateTime, Effect, Layer, Option } from "effect";
import { SecureRandom } from "effect/crypto";

import * as IssueStore from "../../src/modules/issues/store.ts";
import { makeDatabase } from "./sqlite-d1.ts";

export const me = UserId.make("7d1c3c58-1111-4222-8333-444455556666");
export const someoneElse = UserId.make("7d1c3c58-2222-4222-8333-444455556666");

const NOW = "2026-12-11T00:00:00.000Z";

export const connectionOf = (n: number) =>
  ConnectionId.make(`00000000-0000-4000-8000-00000000010${n}`);

export const sourceOf = (n: number) =>
  SourceId.make(`00000000-0000-4000-8000-00000000020${n}`);

/** A User with one Linear Connection whose Identity is "me", and one Source. */
const seedUser = (sqlite: DatabaseSync, userId: UserId, n: number) => {
  sqlite
    .prepare(
      `INSERT INTO users (id, email, name, google_subject, created_at, updated_at)
       VALUES (?, ?, 'Sam', ?, ?, ?)`
    )
    .run(userId, `sam${n}@example.com`, `google-${n}`, NOW, NOW);
  sqlite
    .prepare(
      `INSERT INTO connection (id, user_id, provider, external_account_id, label,
         display_name, identity_external_id, identity_name, created_at, updated_at)
       VALUES (?, ?, 'linear', ?, 'Work', 'Work', 'me', 'Sam', ?, ?)`
    )
    .run(connectionOf(n), userId, `org-${n}`, NOW, NOW);
  sqlite
    .prepare(
      `INSERT INTO source (id, connection_id, external_id, kind, name)
       VALUES (?, ?, 'team', 'team', 'Engineering')`
    )
    .run(sourceOf(n), connectionOf(n));
};

export const at = (minute: number) =>
  DateTime.makeUnsafe(Date.UTC(2026, 11, 10, 9, minute));

export const todo = {
  externalId: "todo",
  name: "Todo",
  category: "todo",
  position: 2,
} as const;

export const inProgress = {
  externalId: "progress",
  name: "In Progress",
  category: "in_progress",
  position: 3,
} as const;

export const pulled = (more: Partial<ProviderIssue> = {}): ProviderIssue => ({
  externalId: "issue-1",
  sourceExternalId: "team",
  key: "ENG-1",
  title: "Retry webhook deliveries",
  url: Option.some("https://linear.app/x/issue/ENG-1"),
  status: todo,
  assigneeExternalId: Option.some("me"),
  priority: Option.none(),
  dueOn: Option.none(),
  updatedAt: at(0),
  gone: false,
  latestComment: Option.none(),
  relations: Option.none(),
  ...more,
});

export const comment = (minute: number, byIdentity: boolean) =>
  Option.some({ createdAt: at(minute), byIdentity });

export const setup = () => {
  const database = makeDatabase();
  seedUser(database.sqlite, me, 1);
  seedUser(database.sqlite, someoneElse, 2);

  const layer = IssueStore.layer.pipe(
    Layer.provide(Layer.mergeAll(database.layer, SecureRandom.layerWebCrypto))
  );

  const run = async <A, E>(
    f: (store: IssueStore.StoreShape) => Effect.Effect<A, E>
  ) =>
    await Effect.runPromise(
      Effect.provide(Effect.flatMap(Effect.service(IssueStore.Store), f), layer)
    );

  /**
   * Writes what a pull, or an Action (`markUnread: false`), returned, and
   * what the upsert saw change for Notifications.
   */
  const upsert = async (
    issue: ProviderIssue,
    options: {
      readonly markUnread: boolean;
      readonly n?: number;
      readonly mentioned?: boolean;
      readonly followed?: boolean;
    }
  ) => {
    const n = options.n ?? 1;

    return await run((store) =>
      store.upsertChanged({
        connectionId: connectionOf(n),
        identityExternalId: "me",
        sources: new Map([
          ["team", { id: sourceOf(n), followed: options.followed ?? false }],
        ]),
        issues: [issue],
        markUnread: options.markUnread,
        mentioned: options.mentioned ?? false,
      })
    );
  };

  /** Like `upsert`, and returns how many rows it wrote. */
  const write = async (
    issue: ProviderIssue,
    options: Parameters<typeof upsert>[1]
  ) => {
    const { written } = await upsert(issue, options);

    return written;
  };

  /** Whether My Issues shows the User's one Issue as unread. */
  const unread = async (userId: UserId = me) => {
    const [issue] = await run((store) =>
      store.list({ userId, view: "mine", sourceId: Option.none() })
    );

    return issue?.unread;
  };

  const idOf = async (userId: UserId = me) => {
    const [issue] = await run((store) =>
      store.list({ userId, view: "mine", sourceId: Option.none() })
    );

    return IssueId.make(String(issue?.id));
  };

  /** The keys a View lists for a User, with each Snooze's end. */
  const listed = async (
    view: "mine" | "snoozed" | "needsReply",
    userId: UserId = me
  ): Promise<readonly (readonly [string, string | null])[]> => {
    const issues = await run((store) =>
      store.list({ userId, view, sourceId: Option.none() })
    );

    return issues.map((issue) => [
      issue.key,
      Option.match(issue.snooze, {
        onNone: () => null,
        onSome: (snooze) =>
          Option.match(snooze.until, {
            onNone: () => "until it changes",
            onSome: DateTime.formatIso,
          }),
      }),
    ]);
  };

  return { ...database, run, upsert, write, unread, idOf, listed };
};
