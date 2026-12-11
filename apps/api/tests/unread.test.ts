/// <reference types="node" />
import type { DatabaseSync } from "node:sqlite";

import { ConnectionId, IssueId, SourceId, UserId } from "@padukan/domain";
import type { ProviderIssue } from "@padukan/providers";
import { DateTime, Effect, Layer, Option } from "effect";
import { SecureRandom } from "effect/crypto";
import { describe, expect, it } from "vite-plus/test";

import * as IssueStore from "../src/modules/issues/store.ts";
import { makeDatabase } from "./support/sqlite-d1.ts";

const me = UserId.make("7d1c3c58-1111-4222-8333-444455556666");
const someoneElse = UserId.make("7d1c3c58-2222-4222-8333-444455556666");

const NOW = "2026-12-11T00:00:00.000Z";

const connectionOf = (n: number) =>
  ConnectionId.make(`00000000-0000-4000-8000-00000000010${n}`);

const sourceOf = (n: number) =>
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

const at = (minute: number) =>
  DateTime.makeUnsafe(Date.UTC(2026, 11, 10, 9, minute));

const todo = {
  externalId: "todo",
  name: "Todo",
  category: "todo",
  position: 2,
} as const;

const inProgress = {
  externalId: "progress",
  name: "In Progress",
  category: "in_progress",
  position: 3,
} as const;

const pulled = (more: Partial<ProviderIssue> = {}): ProviderIssue => ({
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
  ...more,
});

const comment = (minute: number, byIdentity: boolean) =>
  Option.some({ createdAt: at(minute), byIdentity });

const setup = () => {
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

  /** Writes what a pull, or an Action (`markUnread: false`), returned. */
  const write = async (
    issue: ProviderIssue,
    options: { readonly markUnread: boolean; readonly n?: number }
  ) => {
    const n = options.n ?? 1;

    return await run((store) =>
      store.upsertChanged({
        connectionId: connectionOf(n),
        identityExternalId: "me",
        sources: new Map([["team", { id: sourceOf(n), followed: false }]]),
        issues: [issue],
        markUnread: options.markUnread,
      })
    );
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

  return { ...database, run, write, unread, idOf };
};

describe("unread Issues", () => {
  it("marks nothing on a Connection's first pull", async () => {
    const { write, unread } = setup();

    await write(pulled({ latestComment: comment(0, false) }), {
      markUnread: false,
    });

    await expect(unread()).resolves.toBeFalsy();
  });

  it("marks an Issue that comes into scope after the first pull", async () => {
    const { write, unread } = setup();

    await write(pulled(), { markUnread: true });

    await expect(unread()).resolves.toBeTruthy();
  });

  it("marks a change of Status or assignee that sync sees", async () => {
    const { write, unread, run, idOf } = setup();
    await write(pulled(), { markUnread: false });

    await write(pulled({ status: inProgress, updatedAt: at(5) }), {
      markUnread: true,
    });
    await expect(unread()).resolves.toBeTruthy();

    const id = await idOf();
    await run((store) =>
      store.markRead({ userId: me, ids: [id], unread: false })
    );
    await expect(unread()).resolves.toBeFalsy();
  });

  it("leaves an unchanged Issue read, and writes nothing", async () => {
    const { write, unread } = setup();
    await write(pulled(), { markUnread: false });

    await expect(write(pulled(), { markUnread: true })).resolves.toBe(0);
    await expect(unread()).resolves.toBeFalsy();
  });

  it("marks a new Comment someone else wrote, but not one the Identity wrote", async () => {
    const { write, unread } = setup();
    await write(pulled({ latestComment: comment(0, false) }), {
      markUnread: false,
    });

    // Linear may not move `updatedAt` for a Comment.
    await expect(
      write(pulled({ latestComment: comment(3, true) }), { markUnread: true })
    ).resolves.toBe(1);
    await expect(unread()).resolves.toBeFalsy();

    await write(pulled({ latestComment: comment(4, false) }), {
      markUnread: true,
    });
    await expect(unread()).resolves.toBeTruthy();
  });

  it("keeps the newest Comment it saw when a Provider reads none, or an older one", async () => {
    const { write, unread, sqlite } = setup();
    await write(pulled({ latestComment: comment(5, false) }), {
      markUnread: false,
    });

    await write(pulled({ updatedAt: at(6) }), { markUnread: true });
    await write(
      pulled({ updatedAt: at(7), latestComment: comment(1, false) }),
      {
        markUnread: true,
      }
    );

    await expect(unread()).resolves.toBeFalsy();
    expect(
      sqlite
        .prepare("SELECT last_comment_at, last_comment_mine FROM issue")
        .all()
        .map((row) => ({ ...row }))
    ).toStrictEqual([
      { last_comment_at: "2026-12-10T09:05:00.000Z", last_comment_mine: 0 },
    ]);
  });

  it("leaves read state alone for an Action's own change, and keeps it unread", async () => {
    const { write, unread, run, idOf } = setup();
    await write(pulled(), { markUnread: false });

    // The User's own Status change, written through.
    await write(pulled({ status: inProgress, updatedAt: at(5) }), {
      markUnread: false,
    });
    await expect(unread()).resolves.toBeFalsy();

    const id = await idOf();
    await run((store) =>
      store.markRead({ userId: me, ids: [id], unread: true })
    );
    await write(pulled({ status: todo, updatedAt: at(6) }), {
      markUnread: false,
    });
    await expect(unread()).resolves.toBeTruthy();
  });

  it("records the Identity's Comment from Padukan as seen", async () => {
    const { write, unread, run, sqlite } = setup();
    await write(pulled({ latestComment: comment(0, false) }), {
      markUnread: false,
    });

    await run((store) =>
      store.commented({
        connectionId: connectionOf(1),
        externalId: "issue-1",
        createdAt: at(8),
      })
    );

    // The next pull reads the same Comment back from the Provider.
    await write(pulled({ latestComment: comment(8, true) }), {
      markUnread: true,
    });

    await expect(unread()).resolves.toBeFalsy();
    expect(
      sqlite
        .prepare("SELECT last_comment_at, last_comment_mine FROM issue")
        .all()
        .map((row) => ({ ...row }))
    ).toStrictEqual([
      { last_comment_at: "2026-12-10T09:08:00.000Z", last_comment_mine: 1 },
    ]);
  });

  it("changes only the User's own Issues", async () => {
    const { write, unread, run, idOf } = setup();
    await write(pulled(), { markUnread: true });
    await write(pulled(), { markUnread: true, n: 2 });

    const theirs = await idOf(someoneElse);
    await run((store) =>
      store.markRead({ userId: me, ids: [theirs], unread: false })
    );

    await expect(unread(someoneElse)).resolves.toBeTruthy();
  });
});
