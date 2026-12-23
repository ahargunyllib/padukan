/// <reference types="node" />
import { readFileSync } from "node:fs";
import path from "node:path";

import { ConnectionId, SourceId, UserId } from "@padukan/domain";
import { layerRegistry } from "@padukan/providers";
import type { Provider } from "@padukan/providers";
import {
  Cause,
  DateTime,
  Effect,
  Exit,
  Layer,
  Option,
  Predicate,
  Redacted,
} from "effect";
import { SecureRandom } from "effect/crypto";
import { describe, expect, it } from "vite-plus/test";

import * as ConnectionStore from "../src/modules/connections/store.ts";
import * as TokenCipher from "../src/modules/connections/token-cipher.ts";
import * as TokenService from "../src/modules/connections/token-service.ts";
import * as Actions from "../src/modules/issues/actions.ts";
import * as IssueStore from "../src/modules/issues/store.ts";
import * as Sync from "../src/modules/issues/sync.ts";
import * as NativeConnection from "../src/modules/native/native-connection.ts";
import * as Native from "../src/modules/native/native-provider.ts";
import { makeDatabase } from "./support/sqlite-d1.ts";

const me = UserId.make("7d1c3c58-1111-4222-8333-444455556666");
const someoneElse = UserId.make("7d1c3c58-2222-4222-8333-444455556666");

const NOW = "2026-12-11T00:00:00.000Z";

const MIGRATION = path.join(
  import.meta.dirname,
  "../migrations/0006_native.sql"
);

const failureTag = <A, E>(exit: Exit.Exit<A, E>): string => {
  if (Exit.isSuccess(exit)) {
    return "success";
  }

  const error = Cause.squash(exit.cause);

  return Predicate.hasProperty(error, "_tag") ? String(error._tag) : "defect";
};

const setup = () => {
  const database = makeDatabase();

  for (const [id, n] of [
    [me, 1],
    [someoneElse, 2],
  ] as const) {
    database.sqlite
      .prepare(
        `INSERT INTO users (id, email, name, google_subject, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, `sam${n}@example.com`, `Sam ${n}`, `google-${n}`, NOW, NOW);
  }

  const base = Layer.mergeAll(database.layer, SecureRandom.layerWebCrypto);

  const registry = Layer.unwrap(
    Effect.map(Native.make, (provider: Provider) => layerRegistry([provider]))
  );

  const connections = Layer.mergeAll(
    ConnectionStore.layer,
    registry,
    TokenCipher.layerWithOptions({
      key: Redacted.make("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="),
    }),
    NativeConnection.layer
  ).pipe(Layer.provideMerge(base));

  const layer = Layer.mergeAll(Sync.layer, Actions.layer).pipe(
    Layer.provideMerge(IssueStore.layer),
    Layer.provideMerge(TokenService.layer),
    Layer.provideMerge(connections)
  );

  const run = async <A, E>(
    effect: Effect.Effect<
      A,
      E,
      | Actions.Actions
      | Sync.Sync
      | IssueStore.Store
      | ConnectionStore.Store
      | NativeConnection.NativeConnection
    >
  ) => await Effect.runPromise(Effect.exit(Effect.provide(effect, layer)));

  const value = async <A, E>(
    effect: Parameters<typeof run<A, E>>[0]
  ): Promise<A> => {
    const exit = await run(effect);

    if (Exit.isFailure(exit)) {
      throw Cause.squash(exit.cause);
    }

    return exit.value;
  };

  /** The User's Native Connection and its list. */
  const nativeOf = (userId: UserId) => {
    const connection = database.sqlite
      .prepare(
        "SELECT id FROM connection WHERE user_id = ? AND provider = 'native'"
      )
      .all(userId);

    const sources = database.sqlite
      .prepare(
        `SELECT s.id, s.external_id, s.followed FROM source s
         JOIN connection c ON c.id = s.connection_id
         WHERE c.user_id = ? AND c.provider = 'native'`
      )
      .all(userId);

    return { connection, sources };
  };

  const ensureBoth = async () => {
    await value(
      Effect.gen(function* () {
        const native = yield* NativeConnection.NativeConnection;
        yield* native.ensure({ userId: me, name: "Sam 1" });
        yield* native.ensure({ userId: someoneElse, name: "Sam 2" });
      })
    );
  };

  const listOf = (userId: UserId) => {
    const [source] = nativeOf(userId).sources;

    return SourceId.make(String(source?.id));
  };

  const create = async (title: string, notes: string | null = null) =>
    await value(
      Effect.flatMap(Effect.service(Actions.Actions), (actions) =>
        actions.create({
          userId: me,
          payload: {
            sourceId: listOf(me),
            title,
            description: Option.fromNullOr(notes),
          },
        })
      )
    );

  const mine = async (userId: UserId = me) =>
    await value(
      Effect.flatMap(Effect.service(IssueStore.Store), (store) =>
        store.list({ userId, view: "mine", sourceId: Option.none() })
      )
    );

  const search = async (text: string, userId: UserId = me) =>
    await value(
      Effect.flatMap(Effect.service(IssueStore.Store), (store) =>
        store.search({ userId, text })
      )
    );

  return {
    ...database,
    run,
    value,
    nativeOf,
    ensureBoth,
    create,
    mine,
    search,
  };
};

describe("the Native Connection", () => {
  it("is made once per User, with a followed list and no Credential", async () => {
    const { ensureBoth, nativeOf, sqlite } = setup();

    await ensureBoth();
    await ensureBoth();

    const { connection, sources } = nativeOf(me);

    expect(connection).toHaveLength(1);
    expect(
      sources.map((source) => [source.external_id, source.followed])
    ).toStrictEqual([["personal", 1]]);

    const rows = sqlite
      .prepare(
        "SELECT credential_id, identity_external_id FROM connection WHERE provider = 'native' AND user_id = ?"
      )
      .all(me);

    expect(
      rows.map((row) => [row.credential_id, row.identity_external_id])
    ).toStrictEqual([[null, me]]);
  });

  it("is made by the migration for Users who signed up before it", async () => {
    const { sqlite, nativeOf, ensureBoth, value } = setup();
    const sql = readFileSync(MIGRATION, "utf-8");

    // The migration ran before the Users existed; run its backfill again.
    sqlite.exec(sql.slice(sql.indexOf("INSERT INTO connection")));
    await ensureBoth();

    expect(nativeOf(me).connection).toHaveLength(1);
    expect(nativeOf(me).sources).toHaveLength(1);

    // Its ids decode as a Connection's and a Source's.
    const listed = await value(
      Effect.flatMap(Effect.service(ConnectionStore.Store), (store) =>
        store.list({ userId: me })
      )
    );

    expect(listed.map((connection) => connection.provider)).toStrictEqual([
      "native",
    ]);
  });

  it("can't be disconnected", async () => {
    const { ensureBoth, nativeOf, run } = setup();
    await ensureBoth();

    const id = ConnectionId.make(String(nativeOf(me).connection[0]?.id));

    const exit = await run(
      Effect.flatMap(Effect.service(ConnectionStore.Store), (store) =>
        store.remove({ userId: me, id })
      )
    );

    expect(failureTag(exit)).toBe("ConnectionNotFound");
    expect(nativeOf(me).connection).toHaveLength(1);
  });
});

describe("Native Issues", () => {
  it("are created assigned to the User, numbered, and listed in My Issues", async () => {
    const { ensureBoth, create, mine } = setup();
    await ensureBoth();

    const first = await create("Buy milk");
    const second = await create("Call the bank", "Before noon");

    const listed = await mine();

    expect({
      keys: [first.key, second.key],
      url: first.url,
      status: first.status.name,
      assignee: first.assignee,
      source: first.sourceName,
    }).toStrictEqual({
      keys: ["P-1", "P-2"],
      url: Option.none(),
      status: "Todo",
      assignee: "identity",
      source: "Personal",
    });
    expect(listed.map((issue) => issue.key).toSorted()).toStrictEqual([
      "P-1",
      "P-2",
    ]);
    await expect(mine(someoneElse)).resolves.toStrictEqual([]);
  });

  it("move between Todo and Done, and Done leaves My Issues", async () => {
    const { ensureBoth, create, mine, value } = setup();
    await ensureBoth();
    const issue = await create("Buy milk");

    const statuses = await value(
      Effect.flatMap(Effect.service(Actions.Actions), (actions) =>
        actions.statuses({ userId: me, id: issue.id })
      )
    );

    expect(statuses.map((status) => status.name)).toStrictEqual([
      "Todo",
      "Done",
    ]);

    const done = await value(
      Effect.flatMap(Effect.service(Actions.Actions), (actions) =>
        actions.setStatus({ userId: me, id: issue.id, status: Native.DONE })
      )
    );

    expect(done.status.category).toBe("done");
    await expect(mine()).resolves.toStrictEqual([]);
  });

  it("can be unassigned, and stay in the list's Source View", async () => {
    const { ensureBoth, create, mine, value } = setup();
    await ensureBoth();
    const issue = await create("Buy milk");

    const unassigned = await value(
      Effect.flatMap(Effect.service(Actions.Actions), (actions) =>
        actions.setAssignee({ userId: me, id: issue.id, assignee: "nobody" })
      )
    );

    expect(unassigned.assignee).toBe("nobody");
    await expect(mine()).resolves.toStrictEqual([]);

    const inList = await value(
      Effect.flatMap(Effect.service(IssueStore.Store), (store) =>
        store.list({
          userId: me,
          view: "unassigned",
          sourceId: Option.none(),
        })
      )
    );

    expect(inList.map((found) => found.key)).toStrictEqual(["P-1"]);
  });

  it("keep their notes and Comments", async () => {
    const { ensureBoth, create, value } = setup();
    await ensureBoth();
    const issue = await create("Call the bank", "Before noon");

    const detail = await value(
      Effect.gen(function* () {
        const actions = yield* Actions.Actions;
        yield* actions.addComment({ userId: me, id: issue.id, body: "Busy" });
        yield* actions.addComment({ userId: me, id: issue.id, body: "Done" });

        return yield* actions.detail({ userId: me, id: issue.id });
      })
    );

    expect(detail.description).toStrictEqual(Option.some("Before noon"));
    expect(
      detail.comments.map((comment) => [comment.body, comment.authorName])
    ).toStrictEqual([
      ["Busy", "Sam 1"],
      ["Done", "Sam 1"],
    ]);
  });

  it("refresh from the Native tracker's own rows", async () => {
    const { ensureBoth, create, sqlite, value } = setup();
    await ensureBoth();
    const issue = await create("Buy milk");

    sqlite
      .prepare(
        "UPDATE native_issue SET title = ?, updated_at = ? WHERE user_id = ?"
      )
      .run("Buy oat milk", "2030-01-01T00:00:00.000Z", me);

    const refreshed = await value(
      Effect.flatMap(Effect.service(Actions.Actions), (actions) =>
        actions.refresh({ userId: me, id: issue.id })
      )
    );

    expect(refreshed.title).toBe("Buy oat milk");
  });

  it("stamp each change after the one before, even in the same instant", async () => {
    const { ensureBoth, create, sqlite, value } = setup();
    await ensureBoth();
    const issue = await create("Buy milk");

    // The last change is stamped later than the clock reads now.
    sqlite
      .prepare("UPDATE native_issue SET updated_at = ? WHERE user_id = ?")
      .run("2999-01-01T00:00:00.999Z", me);

    const done = await value(
      Effect.flatMap(Effect.service(Actions.Actions), (actions) =>
        actions.setStatus({ userId: me, id: issue.id, status: Native.DONE })
      )
    );

    const unassigned = await value(
      Effect.flatMap(Effect.service(Actions.Actions), (actions) =>
        actions.setAssignee({ userId: me, id: issue.id, assignee: "nobody" })
      )
    );

    expect([done.updatedAt, unassigned.updatedAt]).toStrictEqual([
      DateTime.makeUnsafe("2999-01-01T00:00:01.000Z"),
      DateTime.makeUnsafe("2999-01-01T00:00:01.001Z"),
    ]);
  });

  it("belong to their User only", async () => {
    const { ensureBoth, create, run } = setup();
    await ensureBoth();
    const issue = await create("Buy milk");

    const exit = await run(
      Effect.flatMap(Effect.service(Actions.Actions), (actions) =>
        actions.setStatus({
          userId: someoneElse,
          id: issue.id,
          status: Native.DONE,
        })
      )
    );

    expect(failureTag(exit)).toBe("IssueNotFound");
  });

  it("keep a change made in the same instant as the one before", async () => {
    const { ensureBoth, create, nativeOf, sqlite, value, mine } = setup();
    await ensureBoth();
    const issue = await create("Buy milk");

    const [row] = sqlite
      .prepare("SELECT external_id, source_id FROM issue WHERE id = ?")
      .all(issue.id);

    // Unassigned with the same `updatedAt`, as two quick changes in
    // GitHub's whole seconds can be.
    const written = await value(
      Effect.flatMap(Effect.service(IssueStore.Store), (store) =>
        store.upsertChanged({
          connectionId: ConnectionId.make(
            String(nativeOf(me).connection[0]?.id)
          ),
          identityExternalId: me,
          markUnread: false,
          sources: new Map([
            [
              "personal",
              { id: SourceId.make(String(row?.source_id)), followed: true },
            ],
          ]),
          issues: [
            {
              externalId: String(row?.external_id),
              sourceExternalId: "personal",
              key: issue.key,
              title: issue.title,
              url: Option.none(),
              status: issue.status,
              assigneeExternalId: Option.none(),
              priority: Option.none(),
              dueOn: Option.none(),
              updatedAt: issue.updatedAt,
              gone: false,
              latestComment: Option.none(),
              relations: Option.none(),
            },
          ],
        })
      )
    );

    expect(written.written).toBe(1);
    await expect(mine()).resolves.toStrictEqual([]);
  });

  it("sync like any other Provider's, skipping finished ones the first time", async () => {
    const { ensureBoth, sqlite, nativeOf, mine, value } = setup();
    await ensureBoth();

    // Written straight to the Native tracker, as if from elsewhere.
    const insert = sqlite.prepare(
      `INSERT INTO native_issue (id, user_id, number, title, done, assigned, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
    );

    insert.run("open-one", me, 1, "Open", 0, NOW, NOW);
    insert.run("done-one", me, 2, "Done", 1, NOW, NOW);

    const result = await value(
      Effect.flatMap(Effect.service(Sync.Sync), (sync) =>
        sync.sync({
          userId: me,
          connectionId: ConnectionId.make(
            String(nativeOf(me).connection[0]?.id)
          ),
        })
      )
    );

    expect(result).toStrictEqual({
      outcome: "synced",
      changed: 1,
      more: false,
    });
    const listed = await mine();

    expect(listed.map((issue) => issue.title)).toStrictEqual(["Open"]);
  });
});

/** Three Native Issues of mine, and a search over them that gives titles. */
const seeded = async () => {
  const { ensureBoth, create, search } = setup();
  await ensureBoth();

  await create("Buy milk");
  const bank = await create("Call the bank");
  await create("Pay 100% of rent_due");

  const titles = async (text: string, userId: UserId = me) => {
    const found = await search(text, userId);

    return found.map((issue) => issue.title);
  };

  return { bank, titles };
};

describe("Issue search", () => {
  it("finds open Issues by every word of a title, or by key", async () => {
    const { bank, titles } = await seeded();

    await expect(titles("milk")).resolves.toStrictEqual(["Buy milk"]);
    await expect(titles("BANK  call")).resolves.toStrictEqual([
      "Call the bank",
    ]);
    await expect(titles(bank.key.toLowerCase())).resolves.toStrictEqual([
      "Call the bank",
    ]);
    await expect(titles("milk bank")).resolves.toStrictEqual([]);
  });

  it("matches % and _ as themselves, and only the User's Issues", async () => {
    const { titles } = await seeded();

    await expect(titles("100%")).resolves.toStrictEqual([
      "Pay 100% of rent_due",
    ]);
    await expect(titles("t_d")).resolves.toStrictEqual([
      "Pay 100% of rent_due",
    ]);
    await expect(titles("   ")).resolves.toStrictEqual([]);
    await expect(titles("milk", someoneElse)).resolves.toStrictEqual([]);
  });

  it("finds Done Issues too, after the open ones", async () => {
    const { ensureBoth, create, search, value } = setup();
    await ensureBoth();

    const milk = await create("Buy milk");
    await create("Pay the milkman");

    await value(
      Effect.flatMap(Effect.service(Actions.Actions), (actions) =>
        actions.setStatus({ userId: me, id: milk.id, status: Native.DONE })
      )
    );

    const found = await search("milk");

    expect(
      found.map((issue) => [issue.title, issue.status.name])
    ).toStrictEqual([
      ["Pay the milkman", "Todo"],
      ["Buy milk", "Done"],
    ]);
  });
});
