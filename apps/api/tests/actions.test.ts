import type { Issue } from "@padukan/domain";
import {
  ConnectionId,
  IssueId,
  IssueNotFound,
  ProviderForbidden,
  SourceId,
  SourceNotFound,
  UserId,
} from "@padukan/domain";
import type { Provider, ProviderIssue } from "@padukan/providers";
import {
  Cause,
  DateTime,
  Effect,
  Exit,
  Option,
  Predicate,
  Redacted,
} from "effect";
import { describe, expect, it } from "vite-plus/test";

import * as TokenService from "../src/modules/connections/token-service.ts";
import * as Actions from "../src/modules/issues/actions.ts";
import * as IssueStore from "../src/modules/issues/store.ts";

const connectionId = ConnectionId.make("0b8f2a4e-1111-4222-8333-444455556666");
const userId = UserId.make("7d1c3c58-1111-4222-8333-444455556666");
const issueId = IssueId.make("1a2b3c4d-1111-4222-8333-444455556666");
const sourceId = SourceId.make("5e0c3c58-1111-4222-8333-444455556666");

const unused = () => Effect.die("not used in this test");

const done = {
  externalId: "done",
  name: "Done",
  category: "done",
  position: 5,
} as const;

const updatedAt = DateTime.makeUnsafe(Date.UTC(2026, 11, 10, 9, 30));

const fromProvider: ProviderIssue = {
  externalId: "issue-142",
  sourceExternalId: "team",
  key: "ENG-142",
  title: "Retry webhook deliveries",
  url: Option.some("https://linear.app/x/issue/ENG-142"),
  status: done,
  assigneeExternalId: Option.some("me"),
  priority: Option.none(),
  dueOn: Option.none(),
  updatedAt,
  gone: false,
  latestComment: Option.none(),
  relations: Option.none(),
};

const stored: Issue = {
  id: issueId,
  connectionId,
  sourceId,
  sourceName: "Engineering",
  key: "ENG-142",
  title: "Retry webhook deliveries",
  url: Option.some("https://linear.app/x/issue/ENG-142"),
  status: done,
  assignee: "identity",
  priority: Option.none(),
  dueOn: Option.none(),
  updatedAt,
  unread: false,
  snooze: Option.none(),
  staleSince: Option.none(),
  changedByAgent: false,
  blockedBy: 0,
  subIssues: Option.none(),
};

const failureTag = <A, E>(exit: Exit.Exit<A, E>): string => {
  if (Exit.isSuccess(exit)) {
    return "success";
  }

  const error = Cause.squash(exit.cause);

  return Predicate.hasProperty(error, "_tag") ? String(error._tag) : "defect";
};

interface World {
  readonly setStatus: Provider["setStatus"];
  /** Whether the Source belongs to the User. */
  readonly ownsSource: boolean;
}

const run = async <A, E>(
  world: World,
  act: (actions: Actions.ActionsShape) => Effect.Effect<A, E>
) => {
  const calls: string[] = [];
  const written: string[] = [];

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
    pull: unused,
    get: (_, issue) =>
      Effect.sync(() => {
        calls.push(`get ${issue}`);

        return fromProvider;
      }),
    statusOptions: unused,
    detail: unused,
    addComment: unused,
    setStatus: (connection, issue, status) => {
      calls.push(`setStatus ${issue} ${status}`);

      return world.setStatus(connection, issue, status);
    },
    setAssignee: (_, issue, to) =>
      Effect.sync(() => {
        calls.push(`setAssignee ${issue} ${to}`);

        return { ...fromProvider, assigneeExternalId: Option.none() };
      }),
    createIssue: (_, source) =>
      Effect.sync(() => {
        calls.push(`createIssue ${source}`);

        return fromProvider;
      }),
  };

  const store: IssueStore.StoreShape = {
    list: unused,
    search: unused,
    follow: unused,
    syncState: unused,
    markSynced: unused,
    tracked: unused,
    markRead: unused,
    markAgentChanged: unused,
    snooze: unused,
    commented: () => Effect.void,
    upsertChanged: ({ issues }) =>
      Effect.sync(() => {
        written.push(...issues.map((issue) => issue.key));

        return { written: issues.length, changes: [] };
      }),
    sources: () =>
      Effect.succeed(new Map([["team", { id: sourceId, followed: false }]])),
    listSources: unused,
    issueRef: ({ id }) =>
      id === issueId
        ? Effect.succeed({ connectionId, externalId: "issue-142" })
        : Effect.fail(new IssueNotFound()),
    byExternalId: () => Effect.succeed(stored),
    sourceRef: () =>
      world.ownsSource
        ? Effect.succeed({ connectionId, externalId: "team" })
        : Effect.fail(new SourceNotFound()),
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

  const exit = await Actions.make.pipe(
    Effect.flatMap(act),
    Effect.provideService(IssueStore.Store, IssueStore.Store.of(store)),
    Effect.provideService(
      TokenService.TokenService,
      TokenService.TokenService.of(tokens)
    ),
    Effect.runPromiseExit
  );

  return { exit, calls, written };
};

describe("Actions on Issues", () => {
  it("changes Status in the Provider, then stores what it returned", async () => {
    const result = await run(
      {
        setStatus: () => Effect.succeed(fromProvider),
        ownsSource: true,
      },
      (actions) => actions.setStatus({ userId, id: issueId, status: done })
    );

    expect(result.calls).toStrictEqual(["setStatus issue-142 done"]);
    expect(result.written).toStrictEqual(["ENG-142"]);
    expect(result.exit).toStrictEqual(Exit.succeed(stored));
  });

  it("stores nothing when the Provider refuses the change", async () => {
    const result = await run(
      {
        setStatus: () => Effect.fail(new ProviderForbidden()),
        ownsSource: true,
      },
      (actions) => actions.setStatus({ userId, id: issueId, status: done })
    );

    expect(result.written).toStrictEqual([]);
    expect(failureTag(result.exit)).toBe("ProviderForbidden");
  });

  it("changes the assignee in the Provider, then stores what it returned", async () => {
    const result = await run(
      { setStatus: unused, ownsSource: true },
      (actions) =>
        actions.setAssignee({ userId, id: issueId, assignee: "nobody" })
    );

    expect(result.calls).toStrictEqual(["setAssignee issue-142 nobody"]);
    expect(result.written).toStrictEqual(["ENG-142"]);
  });

  it("refreshes an Issue from the Provider, then stores what it returned", async () => {
    const result = await run(
      { setStatus: unused, ownsSource: true },
      (actions) => actions.refresh({ userId, id: issueId })
    );

    expect(result.calls).toStrictEqual(["get issue-142"]);
    expect(result.written).toStrictEqual(["ENG-142"]);
    expect(result.exit).toStrictEqual(Exit.succeed(stored));
  });

  it("refuses an Issue the User doesn't have", async () => {
    const result = await run(
      { setStatus: unused, ownsSource: true },
      (actions) =>
        actions.setStatus({
          userId,
          id: IssueId.make("9f9f9f9f-1111-4222-8333-444455556666"),
          status: done,
        })
    );

    expect(result.calls).toStrictEqual([]);
    expect(failureTag(result.exit)).toBe("IssueNotFound");
  });

  it("creates only in a Source of the User's own Connections", async () => {
    const payload = {
      sourceId,
      title: "Draft the launch post",
      description: Option.none(),
    };

    const refused = await run({ setStatus: unused, ownsSource: false }, (a) =>
      a.create({ userId, payload })
    );

    expect(refused.calls).toStrictEqual([]);
    expect(failureTag(refused.exit)).toBe("SourceNotFound");

    const created = await run({ setStatus: unused, ownsSource: true }, (a) =>
      a.create({ userId, payload })
    );

    expect(created.calls).toStrictEqual(["createIssue team"]);
    expect(created.written).toStrictEqual(["ENG-142"]);
  });
});
