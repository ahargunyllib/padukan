import {
  Cause,
  DateTime,
  Effect,
  Exit,
  Option,
  Predicate,
  Redacted,
} from "effect";
import { Digest } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import { HttpClient } from "effect/http";
import { describe, expect, it } from "vite-plus/test";

import * as GitHubFake from "../src/github/github-fake.ts";
import type { FixtureIssue } from "../src/github/github-fixtures.ts";
import * as GitHub from "../src/github/github-provider.ts";
import type {
  Pkce,
  ProviderConnection,
  ProviderIssue,
  PullRequest,
} from "../src/provider.ts";

const redirectUri = new URL(
  "http://localhost:3100/connections/github/callback"
);

const SAM = "sam-rivera";
const NORTHWIND = "northwind-labs";

const failureTag = <A, E>(exit: Exit.Exit<A, E>): string => {
  if (Exit.isSuccess(exit)) {
    return "success";
  }

  const error = Cause.squash(exit.cause);

  return Predicate.hasProperty(error, "_tag") ? String(error._tag) : "defect";
};

type Service = GitHub.GitHubProvider["Service"];

const run = async <A, E>(
  body: (
    provider: Service,
    state: GitHubFake.FakeGitHubState
  ) => Effect.Effect<A, E, Digest.Digest>
) => {
  const state = GitHubFake.makeState();

  return await Effect.gen(function* () {
    const provider = yield* GitHubFake.make(
      GitHubFake.fakeOptions(redirectUri),
      state
    );

    return yield* body(provider, state);
  }).pipe(Effect.provide(Digest.layerWebCrypto), Effect.runPromiseExit);
};

const pkceFor = (verifier: string) =>
  Effect.gen(function* () {
    const digest = yield* Digest.Digest;

    const challenge = Base64Url.encode(
      yield* digest.digest(Digest.sha256, new TextEncoder().encode(verifier))
    );

    const pkce: Pkce = { verifier: Redacted.make(verifier), challenge };

    return pkce;
  });

/** Runs the fake consent screen and returns the code it hands back. */
const consent = (url: URL) => {
  const html = GitHubFake.consentPage(url.searchParams);
  const [href] = [...html.matchAll(/href="(?<href>[^"]+)"/gu)];

  return (
    new URL(
      (href?.groups?.href ?? "").replaceAll("&amp;", "&")
    ).searchParams.get("code") ?? ""
  );
};

/** Authorizes once and returns a Connection for each account. */
const connect = (provider: Service) =>
  Effect.gen(function* () {
    const pkce = yield* pkceFor("verifier");
    const url = yield* provider.authorizeUrl({ state: "s", pkce });
    const tokens = yield* provider.exchangeCode({ code: consent(url), pkce });
    const identity = yield* provider.identity(tokens);
    const drafts = yield* provider.discover(tokens);

    const connectionOf = (login: string): ProviderConnection => ({
      accessToken: tokens.accessToken,
      externalAccountId:
        drafts.find((draft) => draft.displayName === login)
          ?.externalAccountId ?? "",
      identityExternalId: identity.externalId,
    });

    return { tokens, identity, drafts, connectionOf };
  });

const firstPull: PullRequest = {
  since: Option.none(),
  followed: [],
  tracked: [],
  page: Option.none(),
};

/** An Issue's newest Comment, as "<time> mine" or "<time> theirs". */
const newest = (issue: ProviderIssue | undefined) =>
  Option.map(
    issue?.latestComment ?? Option.none(),
    (comment) =>
      `${DateTime.formatIso(comment.createdAt)} ${comment.byIdentity ? "mine" : "theirs"}`
  );

const describeIssue = (issue: ProviderIssue, identity: string) => {
  const assignee = Option.match(issue.assigneeExternalId, {
    onNone: () => "nobody",
    onSome: (id) => (id === identity ? "identity" : "someone"),
  });

  return `${issue.key} ${issue.status.name} ${assignee}`;
};

/** Reads every page of a pull, the way sync does, but without a page cap. */
const pullAll = (
  provider: Service,
  connection: ProviderConnection,
  request: Omit<PullRequest, "page">
) =>
  Effect.gen(function* () {
    const pages: (readonly ProviderIssue[])[] = [];
    let page = Option.none<string>();

    do {
      const pulled = yield* provider.pull(connection, { ...request, page });
      pages.push(pulled.issues);
      page = pulled.nextPage;
    } while (Option.isSome(page) && pages.length < 50);

    return pages;
  });

/** The key an added fixture Issue gets: its repository name and number. */
const keyOf = (issue: FixtureIssue) =>
  `${issue.repositoryId === 830_000_201 ? "storefront" : "design-system"}#${issue.number}`;

/** An Issue's relations, or none when the pull didn't return it. */
const relationsOf = (issue: ProviderIssue | undefined) =>
  issue === undefined ? Option.none() : issue.relations;

describe("GitHub.statusOf", () => {
  it.each([
    ["open", null, "Open", "todo"],
    ["OPEN", "REOPENED", "Open", "todo"],
    ["closed", "completed", "Closed", "done"],
    ["closed", null, "Closed", "done"],
    ["CLOSED", "NOT_PLANNED", "Not planned", "canceled"],
    ["closed", "duplicate", "Duplicate", "canceled"],
  ])("maps %s + %s to %s (%s)", (state, reason, name, category) => {
    const status = GitHub.statusOf(state, reason);

    expect([status.name, status.category]).toStrictEqual([name, category]);
  });
});

describe("the real GitHub authorize URL", () => {
  it("authorizes the GitHub App with PKCE", async () => {
    const url = await Effect.gen(function* () {
      const provider = yield* GitHub.make({
        appSlug: Option.none(),
        clientId: "client",
        clientSecret: Redacted.make("secret"),
        redirectUri,
      });

      return yield* provider.authorizeUrl({
        state: "state",
        pkce: { verifier: Redacted.make("v"), challenge: "challenge" },
      });
    }).pipe(
      Effect.provideService(
        HttpClient.HttpClient,
        HttpClient.make(() => Effect.die("no requests expected"))
      ),
      Effect.runPromise
    );

    expect(url.origin + url.pathname).toBe(GitHub.AUTHORIZE_ENDPOINT);
    expect(Object.fromEntries(url.searchParams)).toStrictEqual({
      client_id: "client",
      redirect_uri: redirectUri.href,
      state: "state",
      code_challenge: "challenge",
      code_challenge_method: "S256",
    });
  });
});

describe("the fake GitHub", () => {
  it("finds every account where the app is installed, from one grant", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { identity, drafts, tokens, connectionOf } =
          yield* connect(provider);

        const sources = yield* provider.listSources(connectionOf(NORTHWIND));

        return {
          identity: identity.name,
          accounts: drafts.map((draft) => draft.displayName),
          sources: sources.map((source) => `${source.kind} ${source.name}`),
          refreshes: Option.isSome(tokens.refreshToken),
          expires: Option.isSome(tokens.expiresAt),
        };
      })
    );

    expect(exit).toStrictEqual(
      Exit.succeed({
        identity: "Sam Rivera",
        accounts: [SAM, NORTHWIND],
        sources: ["repo storefront", "repo design-system"],
        refreshes: true,
        expires: true,
      })
    );
  });

  it("rejects a code exchanged with the wrong verifier", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const pkce = yield* pkceFor("right");
        const url = yield* provider.authorizeUrl({ state: "s", pkce });

        return yield* provider.exchangeCode({
          code: consent(url),
          pkce: yield* pkceFor("wrong"),
        });
      })
    );

    expect(failureTag(exit)).toBe("ProviderAuthExpired");
  });

  it("rotates the refresh token, and a revoked one means reconnect", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { tokens } = yield* connect(provider);
        const refreshToken = Option.getOrThrow(tokens.refreshToken);
        const next = yield* provider.refresh({ refreshToken });

        const revoked = yield* Effect.exit(
          provider.refresh({
            refreshToken: Redacted.make("fake-gh-refresh.x.revoked"),
          })
        );

        return {
          rotated:
            Redacted.value(Option.getOrThrow(next.refreshToken)) !==
            Redacted.value(refreshToken),
          revoked: failureTag(revoked),
        };
      })
    );

    expect(exit).toStrictEqual(
      Exit.succeed({ rotated: true, revoked: "ProviderAuthExpired" })
    );
  });

  it("maps a bad access token to ProviderAuthExpired", async () => {
    const exit = await run((provider) =>
      provider.identity({ accessToken: Redacted.make("nope") })
    );

    expect(failureTag(exit)).toBe("ProviderAuthExpired");
  });

  it("pulls the open Issues assigned to the Identity, one account each", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { identity, connectionOf } = yield* connect(provider);

        const pulled = yield* Effect.forEach([SAM, NORTHWIND], (login) =>
          provider.pull(connectionOf(login), firstPull)
        );

        return pulled.map((page) => ({
          issues: page.issues.map((issue) =>
            describeIssue(issue, identity.externalId)
          ),
          more: Option.isSome(page.nextPage),
        }));
      })
    );

    expect(exit).toStrictEqual(
      Exit.succeed([
        {
          // Oldest first. Closed Issues stay out of a first pull.
          issues: ["dotfiles#4 Open identity", "dotfiles#6 Open identity"],
          more: false,
        },
        {
          // The pull request assigned to the Identity isn't an Issue.
          issues: [
            "design-system#57 Open identity",
            "storefront#318 Open identity",
          ],
          more: false,
        },
      ])
    );
  });

  it("reads the Issues that mention the Identity, with their newest Comment, on a pull's first page", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { connectionOf } = yield* connect(provider);
        const first = yield* provider.pull(connectionOf(NORTHWIND), firstPull);

        return first.mentioned.map(
          (issue) => `${issue.key} ${Option.getOrNull(newest(issue))}`
        );
      })
    );

    expect(exit).toStrictEqual(
      Exit.succeed(["storefront#322 2026-12-09T14:10:00.000Z theirs"])
    );
  });

  it("reads the newest Comment of assigned Issues in the same GraphQL request", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { connectionOf } = yield* connect(provider);
        const connection = connectionOf(SAM);
        const first = yield* provider.pull(connection, firstPull);

        const target = first.issues.find((issue) => issue.key === "dotfiles#6");

        yield* provider.addComment(
          connection,
          target?.externalId ?? "",
          "Fixed in the next release."
        );

        const next = yield* provider.pull(connection, {
          ...firstPull,
          since: Option.fromUndefinedOr(first.issues.at(-1)?.updatedAt),
        });

        return {
          first: first.issues.map(
            (issue) =>
              `${issue.key} ${Option.getOrElse(newest(issue), () => "none")}`
          ),
          after: newest(
            next.issues.find((issue) => issue.key === "dotfiles#6")
          ).pipe(Option.map((text) => text.endsWith("mine"))),
        };
      })
    );

    expect(exit).toStrictEqual(
      Exit.succeed({
        first: [
          "dotfiles#4 none",
          "dotfiles#6 2026-12-09T17:00:00.000Z theirs",
        ],
        after: Option.some(true),
      })
    );
  });

  it("pulls every open Issue in a Followed Source, whoever owns it", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { identity, connectionOf } = yield* connect(provider);
        const connection = connectionOf(NORTHWIND);
        const sources = yield* provider.listSources(connection);

        const storefront = sources.find(
          (source) => source.name === "storefront"
        );

        const { issues } = yield* provider.pull(connection, {
          ...firstPull,
          followed: [storefront?.externalId ?? ""],
        });

        return issues.map((issue) => describeIssue(issue, identity.externalId));
      })
    );

    expect(exit).toStrictEqual(
      Exit.succeed([
        "design-system#57 Open identity",
        "storefront#322 Open someone",
        "storefront#325 Open nobody",
        "storefront#318 Open identity",
      ])
    );
  });

  it("closes and reopens an Issue, and a later pull sees the change", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { connectionOf } = yield* connect(provider);
        const connection = connectionOf(SAM);
        const first = yield* provider.pull(connection, firstPull);
        const target = first.issues.find((issue) => issue.key === "dotfiles#4");
        const statuses = yield* provider.statusOptions(connection, "");

        const closed = yield* provider.setStatus(
          connection,
          target?.externalId ?? "",
          "not_planned"
        );

        const next = yield* provider.pull(connection, {
          ...firstPull,
          since: Option.fromUndefinedOr(first.issues.at(-1)?.updatedAt),
        });

        const reopened = yield* provider.setStatus(
          connection,
          target?.externalId ?? "",
          "open"
        );

        return {
          statuses: statuses.map((status) => status.name),
          closed: closed.status.name,
          changed: next.issues.map(
            (issue) => `${issue.key} ${issue.status.category}`
          ),
          reopened: reopened.status.name,
        };
      })
    );

    expect(exit).toStrictEqual(
      Exit.succeed({
        statuses: ["Open", "Closed", "Not planned"],
        closed: "Not planned",
        // `since` includes its own second, so the last Issue comes again.
        changed: ["dotfiles#6 todo", "dotfiles#4 canceled"],
        reopened: "Open",
      })
    );
  });

  it("assigns the Identity next to others and unassigns everyone", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { identity, connectionOf } = yield* connect(provider);
        const connection = connectionOf(NORTHWIND);
        const sources = yield* provider.listSources(connection);

        const { issues } = yield* provider.pull(connection, {
          ...firstPull,
          followed: sources.map((source) => source.externalId),
        });

        // Owned by someone else: assigning adds the Identity.
        const target = issues.find((issue) => issue.key === "storefront#322");
        const id = target?.externalId ?? "";

        const assigned = yield* provider.setAssignee(
          connection,
          id,
          "identity"
        );

        const unassigned = yield* provider.setAssignee(
          connection,
          id,
          "nobody"
        );

        const again = yield* provider.setAssignee(connection, id, "nobody");

        return [assigned, unassigned, again].map((issue) =>
          describeIssue(issue, identity.externalId)
        );
      })
    );

    expect(exit).toStrictEqual(
      Exit.succeed([
        "storefront#322 Open identity",
        "storefront#322 Open nobody",
        "storefront#322 Open nobody",
      ])
    );
  });

  it("refuses an assignee change GitHub ignores in a repository the User can't push to", async () => {
    const exit = await run((provider, state) =>
      Effect.gen(function* () {
        const { connectionOf } = yield* connect(provider);
        const connection = connectionOf(NORTHWIND);
        const sources = yield* provider.listSources(connection);

        const { issues } = yield* provider.pull(connection, {
          ...firstPull,
          followed: sources.map((source) => source.externalId),
        });

        const target = issues.find((issue) => issue.key === "storefront#325");
        state.readOnly.push(830_000_201);

        return yield* provider.setAssignee(
          connection,
          target?.externalId ?? "",
          "identity"
        );
      })
    );

    expect(failureTag(exit)).toBe("ProviderForbidden");
  });

  it("brings back a tracked Issue once it is reassigned", async () => {
    const exit = await run((provider, state) =>
      Effect.gen(function* () {
        const { identity, connectionOf } = yield* connect(provider);
        const connection = connectionOf(NORTHWIND);
        const first = yield* provider.pull(connection, firstPull);
        const since = first.issues.at(-1)?.updatedAt;
        const at = state.issues.findIndex((issue) => issue.number === 57);
        const issue = state.issues[at];

        if (issue !== undefined) {
          state.issues[at] = {
            ...issue,
            assigneeIds: [5_810_003],
            updatedAt: "2026-12-11T09:00:00Z",
          };
        }

        const next = yield* provider.pull(connection, {
          ...firstPull,
          since: Option.fromUndefinedOr(since),
          tracked: first.issues.map((tracked) => tracked.externalId),
        });

        return next.issues.map((pulled) =>
          describeIssue(pulled, identity.externalId)
        );
      })
    );

    expect(exit).toStrictEqual(
      Exit.succeed([
        "storefront#318 Open identity",
        "design-system#57 Open someone",
      ])
    );
  });

  it("pages streams of different speeds without skipping an Issue", async () => {
    const exit = await run((provider, state) =>
      Effect.gen(function* () {
        const { connectionOf } = yield* connect(provider);
        const connection = connectionOf(NORTHWIND);
        const sources = yield* provider.listSources(connection);

        const followed = sources.map((source) => source.externalId);

        // 120 Issues: 70 assigned in storefront, 50 nobody owns in
        // design-system, at interleaved times.
        const added: FixtureIssue[] = Array.from({ length: 120 }, (_, n) => ({
          id: 2_800_000_000 + n,
          nodeId: `I_kwDOMany${n}`,
          number: 1000 + n,
          repositoryId: n < 70 ? 830_000_201 : 830_000_202,
          title: `Issue ${n}`,
          body: null,
          state: "open",
          stateReason: null,
          assigneeIds: n < 70 ? [5_810_001] : [],
          updatedAt: DateTime.formatIso(
            DateTime.makeUnsafe(
              Date.UTC(2026, 11, 10, 0, 0, n < 70 ? n * 2 : (n - 70) * 3)
            )
          ).replace(".000Z", "Z"),
          comments: [],
        }));

        state.issues.push(...added);

        const pages = yield* pullAll(provider, connection, {
          since: Option.none(),
          followed,
          tracked: [],
        });

        // After each page, every Issue up to the newest one read so far has
        // been read: the sync cursor can move there.
        const skipped = pages.flatMap((_, index) => {
          const read = pages.slice(0, index + 1).flat();
          const seen = new Set(read.map((issue) => issue.key));

          const cursor = read
            .map((issue) => issue.updatedAt)
            .toSorted(DateTime.Order)
            .at(-1);

          return added.filter(
            (issue) =>
              cursor !== undefined &&
              !DateTime.isGreaterThan(
                DateTime.makeUnsafe(issue.updatedAt),
                cursor
              ) &&
              !seen.has(keyOf(issue))
          );
        });

        const seen = new Set(pages.flat().map((issue) => issue.key));

        return {
          pages: pages.length > 1,
          read: added.every((issue) => seen.has(keyOf(issue))),
          skipped: skipped.length,
          ordered: pages.every((page) =>
            page.every(
              (issue, index) =>
                index === 0 ||
                !DateTime.isLessThan(
                  issue.updatedAt,
                  page[index - 1]?.updatedAt ?? issue.updatedAt
                )
            )
          ),
        };
      })
    );

    expect(exit).toStrictEqual(
      Exit.succeed({ pages: true, read: true, skipped: 0, ordered: true })
    );
  });

  it("reads and adds Comments, and creates an Issue assigned to the Identity", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { identity, connectionOf } = yield* connect(provider);
        const connection = connectionOf(NORTHWIND);
        const { issues } = yield* provider.pull(connection, firstPull);
        const target = issues.find((issue) => issue.key === "storefront#318");

        const added = yield* provider.addComment(
          connection,
          target?.externalId ?? "",
          "Reset the error on input."
        );

        const detail = yield* provider.detail(
          connection,
          target?.externalId ?? ""
        );

        const [source] = yield* provider.listSources(connection);

        const created = yield* provider.createIssue(
          connection,
          source?.externalId ?? "",
          { title: "Add a size guide", description: Option.none() }
        );

        return {
          author: added.authorName,
          description: Option.isSome(detail.description),
          comments: detail.comments.map((comment) => comment.body),
          created: describeIssue(created, identity.externalId),
        };
      })
    );

    expect(exit).toStrictEqual(
      Exit.succeed({
        author: SAM,
        description: true,
        comments: [
          "The form keeps the error state from the first attempt.",
          "Reset the error on input.",
        ],
        created: "storefront#328 Open identity",
      })
    );
  });

  it("reads one Issue as it is now", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { connectionOf } = yield* connect(provider);
        const connection = connectionOf(SAM);
        const first = yield* provider.pull(connection, firstPull);
        const target = first.issues.find((issue) => issue.key === "dotfiles#4");
        const id = target?.externalId ?? "";

        yield* provider.setStatus(connection, id, "completed");
        const issue = yield* provider.get(connection, id);

        return `${issue.key} ${issue.status.name}`;
      })
    );

    expect(exit).toStrictEqual(Exit.succeed("dotfiles#4 Closed"));
  });

  it("reads what blocks an Issue and its sub-issues, from REST and GraphQL", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { connectionOf } = yield* connect(provider);
        const connection = connectionOf(SAM);
        const first = yield* provider.pull(connection, firstPull);

        const pulled = first.issues.find((issue) => issue.key === "dotfiles#4");
        const other = first.issues.find((issue) => issue.key === "dotfiles#6");

        const got = yield* provider.get(connection, pulled?.externalId ?? "");

        return [relationsOf(pulled), relationsOf(got), relationsOf(other)];
      })
    );

    const four = Option.some({
      blockedBy: 2,
      subIssues: Option.some({ closed: 1, total: 3 }),
    });

    expect(exit).toStrictEqual(
      Exit.succeed([
        four,
        four,
        Option.some({ blockedBy: 0, subIssues: Option.none() }),
      ])
    );
  });

  it("answers an unknown Issue with ProviderNotFound", async () => {
    const detail = await run((provider) =>
      Effect.gen(function* () {
        const { connectionOf } = yield* connect(provider);

        return yield* provider.detail(connectionOf(SAM), "missing");
      })
    );

    const get = await run((provider) =>
      Effect.gen(function* () {
        const { connectionOf } = yield* connect(provider);

        return yield* provider.get(connectionOf(SAM), "missing");
      })
    );

    expect(failureTag(detail)).toBe("ProviderNotFound");
    expect(failureTag(get)).toBe("ProviderNotFound");
  });
});
