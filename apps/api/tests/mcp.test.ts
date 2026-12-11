/// <reference types="node" />
import type { DatabaseSync } from "node:sqlite";

import type { AssignTo, IssueDetail, Status } from "@padukan/domain";
import { AccessTokenName, PlanDate, UserId } from "@padukan/domain";
import { Effect, Exit, Layer, Option, Redacted, Schema } from "effect";
import { McpClient, McpProtocol } from "effect/ai";
import type { McpSchema } from "effect/ai";
import { Digest, SecureRandom } from "effect/crypto";
import { FetchHttpClient, HttpRouter } from "effect/http";
import { describe, expect, it } from "vite-plus/test";

import * as AccessTokens from "../src/modules/access-tokens/access-tokens.ts";
import * as Allowlist from "../src/modules/auth/allowlist.ts";
import * as ConnectionStore from "../src/modules/connections/store.ts";
import * as DayPlanStore from "../src/modules/day-plans/store.ts";
import * as Actions from "../src/modules/issues/actions.ts";
import * as IssueStore from "../src/modules/issues/store.ts";
import * as Sync from "../src/modules/issues/sync.ts";
import * as Mcp from "../src/modules/mcp/server.ts";
import { makeDatabase } from "./support/sqlite-d1.ts";

const me = UserId.make("7d1c3c58-1111-4222-8333-444455556666");
const someoneElse = UserId.make("7d1c3c58-2222-4222-8333-444455556666");

const NOW = "2026-12-11T00:00:00.000Z";
const today = PlanDate.make("2026-12-11");

const connectionOf = (n: number) => `00000000-0000-4000-8000-00000000010${n}`;
const sourceOf = (n: number) => `00000000-0000-4000-8000-00000000020${n}`;

const issueOf = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A User with one Connection, one Source and one open Issue, named after `n`. */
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
  sqlite
    .prepare(
      `INSERT INTO issue (id, connection_id, source_id, external_id, key, title, url,
         status_external_id, status_name, status_category, status_position,
         assigned_to_me, external_updated_at, synced_at)
       VALUES (?, ?, ?, ?, ?, 'Retry webhook deliveries', 'https://linear.app',
         'todo', 'Todo', 'todo', 1, 1, ?, ?)`
    )
    .run(
      issueOf(n),
      connectionOf(n),
      sourceOf(n),
      `issue-${n}`,
      `ENG-${n}`,
      NOW,
      NOW
    );
};

const inProgress: Status = {
  externalId: "started",
  name: "In Progress",
  category: "in_progress",
  position: 2,
};

const statuses: readonly Status[] = [
  { externalId: "todo", name: "Todo", category: "todo", position: 1 },
  inProgress,
];

const detail: IssueDetail = {
  description: Option.some("Deliveries fail when the endpoint is slow."),
  comments: [],
};

/**
 * Actions without a Provider: the Issue Store says which Issues the User
 * has, and `setStatus` and `setAssignee` record what they were given.
 */
const fakeActions = (
  issues: IssueStore.StoreShape,
  changed: (Status | AssignTo | "refreshed")[]
) => {
  const owned = <A>(
    userId: UserId,
    id: Parameters<IssueStore.StoreShape["issueRef"]>[0]["id"],
    then: () => Effect.Effect<A>
  ) => Effect.flatMap(issues.issueRef({ userId, id }), then);

  return Actions.Actions.of({
    statuses: ({ userId, id }) =>
      owned(userId, id, () => Effect.succeed(statuses)),
    detail: ({ userId, id }) => owned(userId, id, () => Effect.succeed(detail)),
    refresh: ({ userId, id }) =>
      owned(userId, id, () =>
        Effect.gen(function* () {
          changed.push("refreshed");

          return yield* issues.byExternalId(
            yield* issues.issueRef({ userId, id })
          );
        }).pipe(Effect.orDie)
      ),
    setStatus: ({ userId, id, status }) =>
      owned(userId, id, () =>
        Effect.gen(function* () {
          changed.push(status);

          return yield* issues.byExternalId(
            yield* issues.issueRef({ userId, id })
          );
        }).pipe(Effect.orDie)
      ),
    setAssignee: ({ userId, id, assignee }) =>
      owned(userId, id, () =>
        Effect.gen(function* () {
          changed.push(assignee);

          return yield* issues.byExternalId(
            yield* issues.issueRef({ userId, id })
          );
        }).pipe(Effect.orDie)
      ),
    addComment: () => Effect.die("not used in this test"),
    create: () => Effect.die("not used in this test"),
  });
};

const setup = async () => {
  const database = makeDatabase();
  seedUser(database.sqlite, me, 1);
  seedUser(database.sqlite, someoneElse, 2);

  const crypto = Layer.mergeAll(
    SecureRandom.layerWebCrypto,
    Digest.layerWebCrypto
  );

  const accessTokens = AccessTokens.layer.pipe(
    Layer.provide([database.layer, crypto])
  );

  const issueStore = await IssueStore.make.pipe(
    Effect.provide([database.layer, crypto]),
    Effect.runPromise
  );

  const changed: (Status | AssignTo | "refreshed")[] = [];

  const services = Layer.mergeAll(
    accessTokens,
    Allowlist.layerWithOptions({ emails: new Set(["sam1@example.com"]) }),
    Layer.succeed(IssueStore.Store, issueStore),
    Layer.succeed(Actions.Actions, fakeActions(issueStore, changed)),
    Layer.succeed(
      Sync.Sync,
      Sync.Sync.of({ sync: () => Effect.die("not used in this test") })
    ),
    DayPlanStore.layer.pipe(Layer.provide(database.layer)),
    ConnectionStore.layer.pipe(Layer.provide(database.layer))
  );

  const { handler, dispose } = HttpRouter.toWebHandler(
    Mcp.layer.pipe(Layer.provide(services)),
    { disableLogger: true }
  );

  const tokens = await Effect.runPromise(
    AccessTokens.AccessTokens.useSync((service) => service).pipe(
      Effect.provide(accessTokens)
    )
  );

  /** A secret for `userId`. */
  const secretFor = (userId: UserId) =>
    tokens
      .create({ userId, name: AccessTokenName.make("Claude Code") })
      .pipe(Effect.map(({ secret }) => Redacted.value(secret)));

  /** Runs `use` with an MCP client that sends `secret`. */
  const withClient = <A, E>(
    secret: string | null,
    use: (client: McpClient.McpClient) => Effect.Effect<A, E>
  ) =>
    Effect.gen(function* () {
      const client = yield* McpClient.make({
        name: "test",
        version: "1.0.0",
      }).pipe(
        Effect.provideServiceEffect(
          McpClient.Transport,
          McpClient.http({
            url: "http://padukan.test/mcp",
            protocol: McpProtocol.v2026_07_28,
            headers:
              secret === null ? {} : { authorization: `Bearer ${secret}` },
          })
        )
      );

      return yield* use(client);
    }).pipe(
      Effect.scoped,
      Effect.provide(FetchHttpClient.layer),
      Effect.provideService(
        FetchHttpClient.Fetch,
        async (input, init) => await handler(new Request(input, init))
      )
    );

  return { handler, secretFor, withClient, changed, tokens, dispose };
};

type ToolArguments = NonNullable<
  (typeof McpSchema.CallTool.payloadSchema.Type)["arguments"]
>;

const call = (client: McpClient.McpClient, name: string, args: ToolArguments) =>
  Effect.gen(function* () {
    const tools = yield* client.listTools();
    const tool = tools.find((t) => t.name === name);

    if (tool === undefined) {
      return yield* Effect.die(`No tool named ${name}`);
    }

    return yield* client.callTool({ tool, arguments: args });
  });

const IssueKeys = Schema.Struct({
  issues: Schema.Array(Schema.Struct({ key: Schema.String })),
});

const ReadStates = Schema.Struct({
  issues: Schema.Array(
    Schema.Struct({ unread: Schema.Boolean, changedByAgent: Schema.Boolean })
  ),
});

const PlannedIds = Schema.Struct({ issueIds: Schema.Array(Schema.String) });

describe("MCP server", () => {
  it("answers 401 and asks for a Bearer token without one", async () => {
    const world = await setup();

    const response = await world.handler(
      new Request("http://padukan.test/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      })
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe(
      'Bearer realm="padukan"'
    );
    await world.dispose();
  });

  it("refuses a request without a valid Access Token", async () => {
    const world = await setup();

    const missing = await Effect.runPromiseExit(
      world.withClient(null, (client) => client.listTools())
    );

    const wrong = await Effect.runPromiseExit(
      world.withClient("pdk_not-a-real-token", (client) => client.listTools())
    );

    expect(Exit.isFailure(missing)).toBeTruthy();
    expect(Exit.isFailure(wrong)).toBeTruthy();
    await world.dispose();
  });

  it("refuses an Access Token whose User left the Allowlist", async () => {
    const world = await setup();
    // sam2@example.com isn't on the Allowlist.
    const secret = await Effect.runPromise(world.secretFor(someoneElse));

    const exit = await Effect.runPromiseExit(
      world.withClient(secret, (client) => client.listTools())
    );

    expect(Exit.isFailure(exit)).toBeTruthy();
    await world.dispose();
  });

  it("lists the tools", async () => {
    const world = await setup();
    const secret = await Effect.runPromise(world.secretFor(me));

    const names = await Effect.runPromise(
      world.withClient(secret, (client) =>
        client.listTools().pipe(Effect.map((tools) => tools.map((t) => t.name)))
      )
    );

    expect(names.toSorted()).toStrictEqual([
      "add_comment",
      "add_to_day_plan",
      "create_issue",
      "get_day_plan",
      "get_issue",
      "list_connections",
      "list_issues",
      "list_sources",
      "list_statuses",
      "refresh_issue",
      "remind_me",
      "remove_from_day_plan",
      "set_assignee",
      "set_read",
      "set_status",
      "snooze_issues",
      "sync_connection",
      "unsnooze_issues",
    ]);
    await world.dispose();
  });

  it("lists only the User's own Issues", async () => {
    const world = await setup();
    const secret = await Effect.runPromise(world.secretFor(me));

    const result = await Effect.runPromise(
      world.withClient(secret, (client) =>
        call(client, "list_issues", { view: "mine" })
      )
    );

    const { issues } = Schema.decodeUnknownSync(IssueKeys)(
      result.structuredContent
    );

    expect(issues.map((issue) => issue.key)).toStrictEqual(["ENG-1"]);
    await world.dispose();
  });

  it("changes Status by the Status's name", async () => {
    const world = await setup();
    const secret = await Effect.runPromise(world.secretFor(me));

    const result = await Effect.runPromise(
      world.withClient(secret, (client) =>
        call(client, "set_status", {
          issueId: issueOf(1),
          status: "in progress",
        })
      )
    );

    expect(result.isError).toBeFalsy();
    expect(world.changed).toStrictEqual([inProgress]);
    await world.dispose();
  });

  it("marks what an agent changed, for the User to read", async () => {
    const world = await setup();
    const secret = await Effect.runPromise(world.secretFor(me));

    const listed = await Effect.runPromise(
      world.withClient(secret, (client) =>
        Effect.gen(function* () {
          yield* call(client, "set_status", {
            issueId: issueOf(1),
            status: "in progress",
          });

          return yield* call(client, "list_issues", { view: "mine" });
        })
      )
    );

    expect(
      Schema.decodeUnknownSync(ReadStates)(listed.structuredContent).issues
    ).toStrictEqual([{ unread: true, changedByAgent: true }]);

    const read = await Effect.runPromise(
      world.withClient(secret, (client) =>
        Effect.gen(function* () {
          yield* call(client, "set_read", {
            issueIds: [issueOf(1)],
            unread: false,
          });

          return yield* call(client, "list_issues", { view: "mine" });
        })
      )
    );

    expect(
      Schema.decodeUnknownSync(ReadStates)(read.structuredContent).issues
    ).toStrictEqual([{ unread: false, changedByAgent: false }]);
    await world.dispose();
  });

  it("unassigns an Issue", async () => {
    const world = await setup();
    const secret = await Effect.runPromise(world.secretFor(me));

    const result = await Effect.runPromise(
      world.withClient(secret, (client) =>
        call(client, "set_assignee", {
          issueId: issueOf(1),
          assignee: "nobody",
        })
      )
    );

    expect(result.isError).toBeFalsy();
    expect(world.changed).toStrictEqual(["nobody"]);
    await world.dispose();
  });

  it("refreshes an Issue from its Provider", async () => {
    const world = await setup();
    const secret = await Effect.runPromise(world.secretFor(me));

    const result = await Effect.runPromise(
      world.withClient(secret, (client) =>
        call(client, "refresh_issue", { issueId: issueOf(1) })
      )
    );

    expect(result.isError).toBeFalsy();
    expect(world.changed).toStrictEqual(["refreshed"]);
    await world.dispose();
  });

  it("names the Statuses when none matches", async () => {
    const world = await setup();
    const secret = await Effect.runPromise(world.secretFor(me));

    const result = await Effect.runPromise(
      world.withClient(secret, (client) =>
        call(client, "set_status", { issueId: issueOf(1), status: "Shipped" })
      )
    );

    expect(result.isError).toBeTruthy();
    expect(result.content).toStrictEqual([
      {
        type: "text",
        text: "No such Status. This Issue's Statuses are: Todo, In Progress.",
      },
    ]);
    expect(world.changed).toStrictEqual([]);
    await world.dispose();
  });

  it("refuses another User's Issue", async () => {
    const world = await setup();
    const secret = await Effect.runPromise(world.secretFor(me));

    const result = await Effect.runPromise(
      world.withClient(secret, (client) =>
        call(client, "get_issue", { issueId: issueOf(2) })
      )
    );

    expect(result.isError).toBeTruthy();
    expect(JSON.stringify(result.content)).toContain("IssueNotFound");
    await world.dispose();
  });

  it("adds to and removes from a Day Plan", async () => {
    const world = await setup();
    const secret = await Effect.runPromise(world.secretFor(me));

    const planned = async (name: string) =>
      await world
        .withClient(secret, (client) =>
          call(client, name, { date: today, issueId: issueOf(1) })
        )
        .pipe(
          Effect.map(({ structuredContent }) =>
            Schema.decodeUnknownSync(PlannedIds)(structuredContent)
          ),
          Effect.runPromise
        );

    await expect(planned("add_to_day_plan")).resolves.toStrictEqual({
      issueIds: [issueOf(1)],
    });
    await expect(planned("add_to_day_plan")).resolves.toStrictEqual({
      issueIds: [issueOf(1)],
    });
    await expect(planned("remove_from_day_plan")).resolves.toStrictEqual({
      issueIds: [],
    });
    await world.dispose();
  });

  it("stops working once the Access Token is revoked", async () => {
    const world = await setup();

    const created = await Effect.runPromise(
      world.tokens.create({ userId: me, name: AccessTokenName.make("Laptop") })
    );

    const secret = Redacted.value(created.secret);
    const listTools = world.withClient(secret, (client) => client.listTools());

    const before = await Effect.runPromiseExit(listTools);

    await Effect.runPromise(
      world.tokens.revoke({ userId: me, id: created.accessToken.id })
    );

    const after = await Effect.runPromiseExit(listTools);

    expect(Exit.isSuccess(before)).toBeTruthy();
    expect(Exit.isFailure(after)).toBeTruthy();
    await world.dispose();
  });
});
