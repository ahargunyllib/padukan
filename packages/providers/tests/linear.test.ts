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

import * as LinearFake from "../src/linear/linear-fake.ts";
import * as Linear from "../src/linear/linear-provider.ts";
import type {
  Pkce,
  ProviderConnection,
  ProviderIssue,
} from "../src/provider.ts";

const redirectUri = new URL(
  "http://localhost:3100/connections/linear/callback"
);

const failureTag = <A, E>(exit: Exit.Exit<A, E>): string => {
  if (Exit.isSuccess(exit)) {
    return "success";
  }

  const error = Cause.squash(exit.cause);

  return Predicate.hasProperty(error, "_tag") ? String(error._tag) : "defect";
};

const run = async <A, E>(
  body: (
    provider: Linear.LinearProvider["Service"],
    state: LinearFake.FakeLinearState
  ) => Effect.Effect<A, E, Digest.Digest>
) => {
  const state = LinearFake.makeState();

  return await Effect.gen(function* () {
    const provider = yield* LinearFake.make(
      LinearFake.fakeOptions(redirectUri),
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

/** Runs the fake consent screen and returns the code for one workspace. */
const consent = (url: URL, workspace: number) => {
  const html = LinearFake.consentPage(url.searchParams);

  const links = [...html.matchAll(/href="(?<href>[^"]+)"/gu)].map(
    (match) => new URL((match.groups?.href ?? "").replaceAll("&amp;", "&"))
  );

  return links[workspace]?.searchParams.get("code") ?? "";
};

const connect = (
  provider: Linear.LinearProvider["Service"],
  workspace: number
) =>
  Effect.gen(function* () {
    const pkce = yield* pkceFor(`verifier-${workspace}`);
    const url = yield* provider.authorizeUrl({ state: "s", pkce });

    const tokens = yield* provider.exchangeCode({
      code: consent(url, workspace),
      pkce,
    });

    const identity = yield* provider.identity(tokens);
    const [draft] = yield* provider.discover(tokens);

    const connection: ProviderConnection = {
      accessToken: tokens.accessToken,
      externalAccountId: draft?.externalAccountId ?? "",
      identityExternalId: identity.externalId,
    };

    return { tokens, identity, draft, connection };
  });

/** An Issue's newest Comment, as "<time> mine" or "<time> theirs". */
const mentionedKeys = (page: {
  readonly mentioned: readonly ProviderIssue[];
}) => page.mentioned.map((issue) => issue.key);

const newest = (issue: ProviderIssue | undefined) =>
  Option.map(
    issue?.latestComment ?? Option.none(),
    (comment) =>
      `${DateTime.formatIso(comment.createdAt)} ${comment.byIdentity ? "mine" : "theirs"}`
  );

describe("Linear.categoryOf", () => {
  it.each([
    ["triage", "backlog"],
    ["backlog", "backlog"],
    ["unstarted", "todo"],
    ["started", "in_progress"],
    ["completed", "done"],
    ["canceled", "canceled"],
    ["duplicate", "canceled"],
  ])("maps %s to %s", (type, category) => {
    expect(Linear.categoryOf(type)).toBe(category);
  });
});

describe("the real Linear authorize URL", () => {
  it("asks for consent with PKCE, as the user", async () => {
    const url = await Effect.gen(function* () {
      const provider = yield* Linear.make({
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

    expect(url.origin + url.pathname).toBe(Linear.AUTHORIZE_ENDPOINT);
    expect(Object.fromEntries(url.searchParams)).toStrictEqual({
      client_id: "client",
      redirect_uri: redirectUri.href,
      response_type: "code",
      scope: "read,write",
      state: "state",
      code_challenge: "challenge",
      code_challenge_method: "S256",
      prompt: "consent",
      actor: "user",
    });
  });
});

describe("the fake Linear", () => {
  it("connects each workspace with PKCE and reads the Identity", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const first = yield* connect(provider, 0);
        const second = yield* connect(provider, 1);

        return [first, second].map(({ identity, draft, tokens }) => ({
          identity: identity.name,
          workspace: draft?.displayName,
          refreshes: Option.isSome(tokens.refreshToken),
          expires: Option.isSome(tokens.expiresAt),
        }));
      })
    );

    expect(exit).toStrictEqual(
      Exit.succeed([
        {
          identity: "Sam Rivera",
          workspace: "Northwind",
          refreshes: true,
          expires: true,
        },
        {
          identity: "Sam Rivera",
          workspace: "Side Quest",
          refreshes: true,
          expires: true,
        },
      ])
    );
  });

  it("rejects a code exchanged with the wrong verifier", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const pkce = yield* pkceFor("right");
        const url = yield* provider.authorizeUrl({ state: "s", pkce });
        const wrong = yield* pkceFor("wrong");

        return yield* provider.exchangeCode({
          code: consent(url, 0),
          pkce: wrong,
        });
      })
    );

    expect(failureTag(exit)).toBe("ProviderAuthExpired");
  });

  it("rotates the refresh token, and a revoked one means reconnect", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { tokens } = yield* connect(provider, 0);
        const refreshToken = Option.getOrThrow(tokens.refreshToken);
        const next = yield* provider.refresh({ refreshToken });

        const rotated =
          Redacted.value(Option.getOrThrow(next.refreshToken)) !==
          Redacted.value(refreshToken);

        const revoked = yield* Effect.exit(
          provider.refresh({
            refreshToken: Redacted.make("fake-refresh.0.revoked"),
          })
        );

        return { rotated, revoked: failureTag(revoked) };
      })
    );

    expect(exit).toStrictEqual(
      Exit.succeed({ rotated: true, revoked: "ProviderAuthExpired" })
    );
  });

  it("maps an unknown access token to ProviderAuthExpired", async () => {
    const exit = await run((provider) =>
      provider.identity({ accessToken: Redacted.make("nope") })
    );

    expect(failureTag(exit)).toBe("ProviderAuthExpired");
  });

  it("pulls open assigned Issues first, then only what changed", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { connection } = yield* connect(provider, 0);

        const first = yield* provider.pull(connection, {
          since: Option.none(),
          followed: [],
          tracked: [],
          page: Option.none(),
        });

        const keys = first.issues.map((issue) => issue.key);
        const latest = first.issues.at(-1)?.updatedAt;
        const target = first.issues.find((issue) => issue.key === "ENG-158");

        const statuses = yield* provider.statusOptions(
          connection,
          target?.externalId ?? ""
        );

        const done = statuses.find((status) => status.category === "done");
        yield* provider.setStatus(
          connection,
          target?.externalId ?? "",
          done?.externalId ?? ""
        );

        const next = yield* provider.pull(connection, {
          since: Option.fromUndefinedOr(latest),
          followed: [],
          tracked: [],
          page: Option.none(),
        });

        return {
          keys,
          statuses: statuses.map((status) => status.name),
          changed: next.issues.map(
            (issue) => `${issue.key} ${issue.status.category}`
          ),
        };
      })
    );

    expect(exit).toStrictEqual(
      Exit.succeed({
        // Oldest first. Done, canceled and other people's Issues stay out.
        keys: ["ENG-163", "ENG-158", "OPS-31", "ENG-142", "ENG-151"],
        statuses: [
          "Triage",
          "Backlog",
          "Todo",
          "In Progress",
          "In Review",
          "Done",
          "Canceled",
        ],
        changed: ["ENG-158 done"],
      })
    );
  });

  it("reads each Issue's newest Comment, and finds a new one that didn't move updatedAt", async () => {
    const exit = await run((provider, state) =>
      Effect.gen(function* () {
        const { connection } = yield* connect(provider, 0);

        const first = yield* provider.pull(connection, {
          since: Option.none(),
          followed: [],
          tracked: [],
          page: Option.none(),
        });

        const latest = first.issues.at(-1)?.updatedAt;

        const before = first.issues.find((issue) => issue.key === "ENG-142");

        // Ade replies, and the Issue's `updatedAt` stays where it was.
        const [workspace] = state.workspaces;

        const at = workspace?.issues.findIndex(
          (issue) => issue.id === before?.externalId
        );

        const issue = workspace?.issues[at ?? -1];

        if (
          workspace !== undefined &&
          at !== undefined &&
          issue !== undefined
        ) {
          workspace.issues[at] = {
            ...issue,
            comments: [
              ...issue.comments,
              {
                id: "c0000000-0000-4000-8000-000000000199",
                body: "Any news?",
                createdAt: "2026-12-11T09:00:00.000Z",
                userId: "a1e1c0de-0000-4000-8000-000000000002",
              },
            ],
          };
        }

        const next = yield* provider.pull(connection, {
          since: Option.fromUndefinedOr(latest),
          followed: [],
          tracked: [],
          page: Option.none(),
        });

        return {
          before: newest(before),
          changed: next.issues.map((changed) => changed.key),
          after: newest(next.issues[0]),
        };
      })
    );

    expect(exit).toStrictEqual(
      Exit.succeed({
        before: Option.some("2026-12-08T11:30:00.000Z mine"),
        changed: ["ENG-142"],
        after: Option.some("2026-12-11T09:00:00.000Z theirs"),
      })
    );
  });

  it("reads the Issues that mention the Identity on a pull's first page only", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { connection } = yield* connect(provider, 0);
        const pull = { followed: [], tracked: [] };

        const first = yield* provider.pull(connection, {
          ...pull,
          since: Option.none(),
          page: Option.none(),
        });

        const later = yield* provider.pull(connection, {
          ...pull,
          since: Option.none(),
          page: Option.some("1"),
        });

        const since = yield* provider.pull(connection, {
          ...pull,
          since: Option.some(DateTime.makeUnsafe("2026-12-09T07:00:00.000Z")),
          page: Option.none(),
        });

        return {
          first: mentionedKeys(first),
          later: mentionedKeys(later),
          since: mentionedKeys(since),
        };
      })
    );

    // ENG-170 is Jonas's; a notification that it was assigned isn't a mention.
    expect(exit).toStrictEqual(
      Exit.succeed({ first: ["ENG-170"], later: [], since: [] })
    );
  });

  it("pulls every open Issue in a Followed Source, whoever owns it", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { connection } = yield* connect(provider, 0);
        const sources = yield* provider.listSources(connection);

        const eng = sources.find((source) =>
          Option.contains(source.key, "ENG")
        );

        const { issues } = yield* provider.pull(connection, {
          since: Option.none(),
          followed: [eng?.externalId ?? ""],
          tracked: [],
          page: Option.none(),
        });

        return issues.map((issue) =>
          Option.match(issue.assigneeExternalId, {
            onNone: () => `${issue.key} nobody`,
            onSome: (id) =>
              `${issue.key} ${id === connection.identityExternalId ? "identity" : "someone"}`,
          })
        );
      })
    );

    expect(exit).toStrictEqual(
      Exit.succeed([
        "ENG-163 identity",
        "ENG-172 nobody",
        "ENG-158 identity",
        "OPS-31 identity",
        "ENG-170 someone",
        "ENG-142 identity",
        "ENG-151 identity",
        "ENG-171 nobody",
      ])
    );
  });

  it("reads and adds Comments, and creates an Issue assigned to the Identity", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { connection } = yield* connect(provider, 1);

        const { issues } = yield* provider.pull(connection, {
          since: Option.none(),
          followed: [],
          tracked: [],
          page: Option.none(),
        });

        const target = issues.find((issue) => issue.key === "SQ-12");

        const added = yield* provider.addComment(
          connection,
          target?.externalId ?? "",
          "Yes, let's skip it."
        );

        const detail = yield* provider.detail(
          connection,
          target?.externalId ?? ""
        );

        const [source] = yield* provider.listSources(connection);

        const created = yield* provider.createIssue(
          connection,
          source?.externalId ?? "",
          { title: "Book a venue", description: Option.none() }
        );

        return {
          author: added.authorName,
          comments: detail.comments.map((comment) => comment.body),
          created: `${created.key} ${created.status.category}`,
          mine:
            Option.getOrNull(created.assigneeExternalId) ===
            connection.identityExternalId,
        };
      })
    );

    expect(exit).toStrictEqual(
      Exit.succeed({
        author: "Sam Rivera",
        comments: ["Can we skip the done screen?", "Yes, let's skip it."],
        created: "SQ-15 todo",
        mine: true,
      })
    );
  });

  it("unassigns an Issue and assigns it back to the Identity", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { connection } = yield* connect(provider, 0);

        const { issues } = yield* provider.pull(connection, {
          since: Option.none(),
          followed: [],
          tracked: [],
          page: Option.none(),
        });

        const target = issues.find((issue) => issue.key === "ENG-158");
        const id = target?.externalId ?? "";

        const unassigned = yield* provider.setAssignee(
          connection,
          id,
          "nobody"
        );

        const assigned = yield* provider.setAssignee(
          connection,
          id,
          "identity"
        );

        return [unassigned, assigned].map((issue) =>
          Option.getOrElse(issue.assigneeExternalId, () => "nobody") ===
          connection.identityExternalId
            ? "identity"
            : Option.getOrElse(issue.assigneeExternalId, () => "nobody")
        );
      })
    );

    expect(exit).toStrictEqual(Exit.succeed(["nobody", "identity"]));
  });

  it("reads one Issue as it is now", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { connection } = yield* connect(provider, 0);

        const { issues } = yield* provider.pull(connection, {
          since: Option.none(),
          followed: [],
          tracked: [],
          page: Option.none(),
        });

        const id =
          issues.find((issue) => issue.key === "ENG-158")?.externalId ?? "";

        yield* provider.setAssignee(connection, id, "nobody");
        const issue = yield* provider.get(connection, id);

        return `${issue.key} ${Option.getOrElse(issue.assigneeExternalId, () => "nobody")}`;
      })
    );

    expect(exit).toStrictEqual(Exit.succeed("ENG-158 nobody"));
  });

  it("reads what blocks an Issue and its sub-issues' progress", async () => {
    const exit = await run((provider) =>
      Effect.gen(function* () {
        const { connection } = yield* connect(provider, 0);

        const { issues } = yield* provider.pull(connection, {
          since: Option.none(),
          followed: [],
          tracked: [],
          page: Option.none(),
        });

        return issues
          .filter((issue) =>
            ["ENG-151", "ENG-158", "ENG-163"].includes(issue.key)
          )
          .map((issue) => [issue.key, issue.relations] as const);
      })
    );

    expect(exit).toStrictEqual(
      Exit.succeed([
        [
          "ENG-163",
          Option.some({
            blockedBy: 0,
            subIssues: Option.some({ closed: 0, total: 2 }),
          }),
        ],
        ["ENG-158", Option.some({ blockedBy: 1, subIssues: Option.none() })],
        ["ENG-151", Option.some({ blockedBy: 0, subIssues: Option.none() })],
      ])
    );
  });

  it("answers an unknown Issue with ProviderNotFound", async () => {
    const detail = await run((provider) =>
      Effect.gen(function* () {
        const { connection } = yield* connect(provider, 0);

        return yield* provider.detail(connection, "missing");
      })
    );

    const get = await run((provider) =>
      Effect.gen(function* () {
        const { connection } = yield* connect(provider, 0);

        return yield* provider.get(connection, "missing");
      })
    );

    expect(failureTag(detail)).toBe("ProviderNotFound");
    expect(failureTag(get)).toBe("ProviderNotFound");
  });
});
