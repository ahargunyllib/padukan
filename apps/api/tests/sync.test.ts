import {
  ConnectionId,
  ConnectionLabel,
  SourceId,
  UserId,
} from "@padukan/domain";
import type { Provider, ProviderIssue, PullRequest } from "@padukan/providers";
import { DateTime, Duration, Effect, Exit, Option, Redacted } from "effect";
import { SecureRandom } from "effect/crypto";
import { describe, expect, it } from "vite-plus/test";

import * as ConnectionStore from "../src/modules/connections/store.ts";
import * as TokenService from "../src/modules/connections/token-service.ts";
import * as IssueStore from "../src/modules/issues/store.ts";
import * as Sync from "../src/modules/issues/sync.ts";

const connectionId = ConnectionId.make("0b8f2a4e-1111-4222-8333-444455556666");
const userId = UserId.make("7d1c3c58-1111-4222-8333-444455556666");
const sourceId = SourceId.make("5e0c3c58-1111-4222-8333-444455556666");
const otherSourceId = SourceId.make("5e0c3c58-2222-4222-8333-444455556666");

const unused = () => Effect.die("not used in this test");

const issueAt = (n: number, minute: number): ProviderIssue => ({
  externalId: `issue-${n}`,
  sourceExternalId: "team",
  key: `ENG-${n}`,
  title: `Issue ${n}`,
  url: Option.some(`https://linear.app/x/issue/ENG-${n}`),
  status: {
    externalId: "todo",
    name: "Todo",
    category: "todo",
    position: 2,
  },
  assigneeExternalId: Option.some("me"),
  priority: Option.none(),
  dueOn: Option.none(),
  updatedAt: DateTime.makeUnsafe(Date.UTC(2026, 11, 10, 9, minute)),
  gone: false,
  latestComment: Option.none(),
  relations: Option.none(),
});

interface World {
  readonly lastSyncedAt: Option.Option<DateTime.Utc>;
  readonly since: Option.Option<DateTime.Utc>;
  /** Pages the Provider has, in order. */
  readonly pages: readonly (readonly ProviderIssue[])[];
  /** Whether the Source "team" is followed. "other" never is. */
  readonly followed?: boolean;
  /** Issues that mention the Identity, on the first page. */
  readonly mentioned?: readonly ProviderIssue[];
}

const run = async (world: World) => {
  const pulls: PullRequest[] = [];
  const written: string[] = [];
  let marked: Option.Option<DateTime.Utc> = Option.none();

  const provider: Provider = {
    id: "linear",
    capabilities: { comments: true, create: true, statusModel: "workflow" },
    installUrl: Option.none(),
    authorizeUrl: unused,
    exchangeCode: unused,
    refresh: unused,
    discover: unused,
    identity: unused,
    listSources: unused,
    get: unused,
    statusOptions: unused,
    detail: unused,
    setStatus: unused,
    setAssignee: unused,
    addComment: unused,
    createIssue: unused,
    pull: (_, request) =>
      Effect.sync(() => {
        pulls.push(request);
        const index = Number(Option.getOrElse(request.page, () => "0"));

        return {
          issues: world.pages[index] ?? [],
          mentioned: index === 0 ? (world.mentioned ?? []) : [],
          nextPage:
            index + 1 < world.pages.length
              ? Option.some(String(index + 1))
              : Option.none(),
        };
      }),
  };

  const issueStore: IssueStore.StoreShape = {
    list: unused,
    search: unused,
    follow: unused,
    issueRef: unused,
    byExternalId: unused,
    listSources: unused,
    sourceRef: unused,
    markRead: unused,
    markAgentChanged: unused,
    snooze: unused,
    commented: unused,
    syncState: () =>
      Effect.succeed({ lastSyncedAt: world.lastSyncedAt, since: world.since }),
    markSynced: ({ since }) =>
      Effect.sync(() => {
        marked = since;
      }),
    tracked: () => Effect.succeed(["issue-tracked"]),
    sources: () =>
      Effect.succeed(
        new Map([
          ["team", { id: sourceId, followed: world.followed ?? false }],
          ["other", { id: otherSourceId, followed: false }],
        ])
      ),
    upsertChanged: ({ issues, mentioned }) =>
      Effect.sync(() => {
        written.push(
          ...issues.map((issue) =>
            mentioned === true ? `${issue.key} (mentioned)` : issue.key
          )
        );

        return { written: issues.length, changes: [] };
      }),
  };

  const connectionStore: ConnectionStore.StoreShape = {
    list: unused,
    find: () =>
      Effect.succeed({
        id: connectionId,
        provider: "linear",
        label: ConnectionLabel.make("Work"),
        displayName: "Northwind",
        identityName: "Sam",
        status: "active",
        lastSyncedAt: world.lastSyncedAt,
      }),
    findByAccount: unused,
    saveCredential: unused,
    create: unused,
    reconnect: unused,
    dropUnusedCredentials: unused,
    rename: unused,
    remove: unused,
    replaceSources: unused,
    credential: unused,
    withoutCredential: unused,
    swapTokens: unused,
    markNeedsReconnect: unused,
  };

  const tokens: TokenService.TokenServiceShape = {
    seal: unused,
    withFreshToken: (_, use) =>
      use({
        provider,
        connection: {
          accessToken: Redacted.make("token"),
          externalAccountId: "org",
          identityExternalId: "me",
        },
      }),
  };

  const exit = await Sync.make.pipe(
    Effect.flatMap((sync) => sync.sync({ userId, connectionId })),
    Effect.provideService(IssueStore.Store, IssueStore.Store.of(issueStore)),
    Effect.provideService(
      ConnectionStore.Store,
      ConnectionStore.Store.of(connectionStore)
    ),
    Effect.provideService(
      TokenService.TokenService,
      TokenService.TokenService.of(tokens)
    ),
    Effect.provide(SecureRandom.layerWebCrypto),
    Effect.runPromiseExit
  );

  return {
    exit,
    pulls,
    written,
    marked: Option.map(marked, DateTime.formatIso),
  };
};

const minutesAgo = (minutes: number) =>
  DateTime.subtractDuration(
    DateTime.makeUnsafe(Date.now()),
    Duration.minutes(minutes)
  );

describe("syncing one Connection", () => {
  it("skips a Connection synced under 30 seconds ago", async () => {
    const result = await run({
      lastSyncedAt: Option.some(
        DateTime.subtractDuration(
          DateTime.makeUnsafe(Date.now()),
          Duration.seconds(10)
        )
      ),
      since: Option.none(),
      pages: [[issueAt(1, 0)]],
    });

    expect(result.exit).toStrictEqual(
      Exit.succeed({ outcome: "skipped", changed: 0, more: false })
    );
    expect(result.pulls).toHaveLength(0);
  });

  it("pulls from the cursor minus 2 minutes and moves the cursor to the newest Issue", async () => {
    const result = await run({
      lastSyncedAt: Option.some(minutesAgo(5)),
      since: Option.some(DateTime.makeUnsafe(Date.UTC(2026, 11, 10, 9, 0))),
      pages: [[issueAt(1, 5), issueAt(2, 7)]],
    });

    expect(result.exit).toStrictEqual(
      Exit.succeed({ outcome: "synced", changed: 2, more: false })
    );
    expect(
      result.pulls.map((pull) => ({
        since: Option.map(pull.since, DateTime.formatIso),
        tracked: pull.tracked,
      }))
    ).toStrictEqual([
      {
        since: Option.some("2026-12-10T08:58:00.000Z"),
        tracked: ["issue-tracked"],
      },
    ]);
    expect(result.marked).toStrictEqual(
      Option.some("2026-12-10T09:07:00.000Z")
    );
  });

  it("stores the Issues that mention the Identity without moving the cursor past them", async () => {
    const result = await run({
      lastSyncedAt: Option.some(minutesAgo(5)),
      since: Option.some(DateTime.makeUnsafe("2026-12-10T09:00:00.000Z")),
      pages: [[issueAt(1, 5)]],
      mentioned: [issueAt(2, 30)],
    });

    expect(result.written).toStrictEqual(["ENG-1", "ENG-2 (mentioned)"]);
    expect(result.marked).toStrictEqual(
      Option.some("2026-12-10T09:05:00.000Z")
    );
  });

  it("asks for the Issues of the Followed Sources too", async () => {
    const result = await run({
      lastSyncedAt: Option.none(),
      since: Option.none(),
      pages: [[issueAt(1, 0)]],
      followed: true,
    });

    expect(result.pulls.map((pull) => pull.followed)).toStrictEqual([["team"]]);
  });

  it("moves the cursor past a new Comment that didn't move updatedAt", async () => {
    const withComment = {
      ...issueAt(1, 5),
      latestComment: Option.some({
        createdAt: DateTime.makeUnsafe(Date.UTC(2026, 11, 10, 9, 20)),
        byIdentity: false,
      }),
    };

    const result = await run({
      lastSyncedAt: Option.some(minutesAgo(5)),
      since: Option.some(DateTime.makeUnsafe(Date.UTC(2026, 11, 10, 9, 0))),
      pages: [[withComment, issueAt(2, 7)]],
    });

    expect(result.marked).toStrictEqual(
      Option.some("2026-12-10T09:20:00.000Z")
    );
  });

  it("keeps the cursor in updatedAt order while pages are left", async () => {
    const withComment = {
      ...issueAt(1, 1),
      latestComment: Option.some({
        createdAt: DateTime.makeUnsafe(Date.UTC(2026, 11, 10, 9, 50)),
        byIdentity: false,
      }),
    };

    const result = await run({
      lastSyncedAt: Option.some(minutesAgo(5)),
      since: Option.some(DateTime.makeUnsafe(Date.UTC(2026, 11, 10, 9, 0))),
      pages: [[withComment], [issueAt(2, 2)], [issueAt(3, 3)], [issueAt(4, 4)]],
    });

    expect(result.marked).toStrictEqual(
      Option.some("2026-12-10T09:03:00.000Z")
    );
  });

  it("stops after three pages and leaves the rest for the next poll", async () => {
    const result = await run({
      lastSyncedAt: Option.some(minutesAgo(5)),
      since: Option.some(DateTime.makeUnsafe(Date.UTC(2026, 11, 10, 9, 0))),
      pages: [1, 2, 3, 4].map((n) => [issueAt(n, n)]),
    });

    expect(result.exit).toStrictEqual(
      Exit.succeed({ outcome: "synced", changed: 3, more: true })
    );
    expect(result.written).toStrictEqual(["ENG-1", "ENG-2", "ENG-3"]);
    expect(result.marked).toStrictEqual(
      Option.some("2026-12-10T09:03:00.000Z")
    );
  });

  it("goes back 90 days after a first pull, so the next polls read closed Issues", async () => {
    const recent = {
      ...issueAt(1, 0),
      updatedAt: DateTime.subtractDuration(
        DateTime.makeUnsafe(Date.now()),
        Duration.days(3)
      ),
    };

    const result = await run({
      lastSyncedAt: Option.none(),
      since: Option.none(),
      pages: [[recent]],
    });

    const marked = Option.getOrThrow(result.marked);

    const daysBack =
      (Date.now() - DateTime.toEpochMillis(DateTime.makeUnsafe(marked))) /
      Duration.toMillis(Duration.days(1));

    expect(Math.round(daysBack)).toBe(90);
  });

  it("keeps a first pull's cursor that is older than 90 days", async () => {
    const old = DateTime.subtractDuration(
      DateTime.makeUnsafe(Date.now()),
      Duration.days(200)
    );

    const result = await run({
      lastSyncedAt: Option.none(),
      since: Option.none(),
      pages: [[{ ...issueAt(1, 0), updatedAt: old }]],
    });

    expect(result.marked).toStrictEqual(Option.some(DateTime.formatIso(old)));
  });
});
