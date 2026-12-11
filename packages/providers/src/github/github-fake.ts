/**
 * A fake GitHub behind the real GitHub Provider code. It answers the token
 * endpoint, the REST endpoints and the GraphQL API that `GitHub` calls, from
 * `github-fixtures`, so everything above the HTTP layer (decoding, error
 * mapping, paging, sync, Actions) runs the real code.
 *
 * Its state lives in memory, one copy per Worker isolate, and starts again
 * from the fixtures when the isolate restarts. Changes written through it
 * stay in D1, because Padukan keeps its own copy of each Issue.
 */
import { DateTime, Effect, Layer, Option, Redacted, Schema } from "effect";
import { Digest } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";

import type {
  FixtureComment,
  FixtureInstallation,
  FixtureIssue,
  FixtureRepository,
  FixtureUser,
} from "./github-fixtures";
import {
  installations as fixtureInstallations,
  issues as fixtureIssues,
  others,
  viewer,
} from "./github-fixtures";
import * as GitHub from "./github-provider";

/** Where the fake sends the browser instead of GitHub's consent screen. */
export const CONSENT_PATH = "/api/fake/github/consent";

const ACCESS_LIFETIME_SECONDS = 8 * 60 * 60;

/** The fake's mutable state. Exposed so tests can inspect and change it. */
export interface FakeGitHubState {
  readonly installations: readonly FixtureInstallation[];
  readonly issues: FixtureIssue[];
  /**
   * Repositories the viewer can't push to. GitHub silently drops them as an
   * assignee there.
   */
  readonly readOnly: number[];
  /** How many times a grant was exchanged or refreshed. */
  tokenRequests: number;
  nextId: number;
}

export const makeState = (): FakeGitHubState => ({
  installations: fixtureInstallations,
  issues: [...fixtureIssues],
  readOnly: [],
  tokenRequests: 0,
  nextId: 1,
});

const users: readonly FixtureUser[] = [viewer, ...others];

/** Sends `body` as JSON, the way GitHub answers. */
const json = (
  request: HttpClientRequest.HttpClientRequest,
  status: number,
  body: Schema.Json
) => HttpClientResponse.fromWeb(request, Response.json(body, { status }));

const bodyText = (request: HttpClientRequest.HttpClientRequest) =>
  request.body._tag === "Uint8Array"
    ? new TextDecoder().decode(request.body.body)
    : "";

/** GitHub writes times to the second. */
const nowIso = Effect.map(DateTime.now, (now) =>
  DateTime.formatIso(now).replace(/\.\d+Z$/u, "Z")
);

/** The repository that `matches`, with the installation that holds it. */
const repositoryWhere = (
  state: FakeGitHubState,
  matches: (repository: FixtureRepository) => boolean
) =>
  state.installations.flatMap((installation) =>
    installation.repositories.flatMap((repository) =>
      matches(repository) ? [{ installation, repository }] : []
    )
  )[0];

const findRepository = (state: FakeGitHubState, id: number) =>
  repositoryWhere(state, (repository) => repository.id === id);

const repositoryByNode = (state: FakeGitHubState, nodeId: string) =>
  repositoryWhere(state, (repository) => repository.nodeId === nodeId);

const userNode = (id: number) => users.find((user) => user.id === id)?.nodeId;

const urlOf = (
  installation: FixtureInstallation,
  repository: FixtureRepository,
  issue: FixtureIssue
) =>
  `https://github.com/${installation.account.login}/${repository.name}/issues/${issue.number}`;

/**
 * `comments(last: 1)`: the newest Comment, whose author has an id when it
 * is a User.
 */
const latestComments = (issue: FixtureIssue) => ({
  nodes: issue.comments
    .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-1)
    .map((comment) => {
      const author = users.find((user) => user.login === comment.authorLogin);

      return {
        createdAt: comment.createdAt,
        author: author === undefined ? {} : { id: author.nodeId },
      };
    }),
});

/** GitHub's `percentCompleted`: closed sub-issues, as a whole percent. */
const percentOf = (issue: FixtureIssue) =>
  issue.subIssues === undefined || issue.subIssues.total === 0
    ? 0
    : Math.floor((issue.subIssues.completed / issue.subIssues.total) * 100);

/** An Issue in GraphQL's shape. */
const issueNode = (state: FakeGitHubState, issue: FixtureIssue) => {
  const found = findRepository(state, issue.repositoryId);

  if (found === undefined) {
    return null;
  }

  return {
    id: issue.nodeId,
    number: issue.number,
    title: issue.title,
    url: urlOf(found.installation, found.repository, issue),
    updatedAt: issue.updatedAt,
    state: issue.state.toUpperCase(),
    stateReason: issue.stateReason?.toUpperCase() ?? null,
    repository: {
      id: found.repository.nodeId,
      name: found.repository.name,
      owner: { id: found.installation.account.nodeId },
    },
    assignees: {
      nodes: issue.assigneeIds.flatMap((id) => {
        const nodeId = userNode(id);

        return nodeId === undefined ? [] : [{ id: nodeId }];
      }),
    },
    comments: latestComments(issue),
    subIssuesSummary: {
      total: issue.subIssues?.total ?? 0,
      completed: issue.subIssues?.completed ?? 0,
      percentCompleted: percentOf(issue),
    },
    issueDependenciesSummary: {
      blockedBy: issue.blockedBy ?? 0,
      blocking: 0,
      totalBlockedBy: issue.blockedBy ?? 0,
      totalBlocking: 0,
    },
  };
};

/** An Issue in `GET /issues`' shape, trimmed to the fields that matter. */
const restIssue = (state: FakeGitHubState, issue: FixtureIssue) => {
  const found = findRepository(state, issue.repositoryId);

  if (found === undefined) {
    return null;
  }

  const { installation, repository } = found;
  const url = urlOf(installation, repository, issue);

  const item = {
    id: issue.id,
    node_id: issue.nodeId,
    number: issue.number,
    title: issue.title,
    html_url: url,
    state: issue.state,
    state_reason: issue.stateReason,
    updated_at: issue.updatedAt,
    sub_issues_summary: {
      total: issue.subIssues?.total ?? 0,
      completed: issue.subIssues?.completed ?? 0,
      percent_completed: percentOf(issue),
    },
    issue_dependencies_summary: {
      blocked_by: issue.blockedBy ?? 0,
      blocking: 0,
      total_blocked_by: issue.blockedBy ?? 0,
      total_blocking: 0,
    },
    assignees: issue.assigneeIds.flatMap((id) => {
      const user = users.find((candidate) => candidate.id === id);

      return user === undefined
        ? []
        : [{ id: user.id, node_id: user.nodeId, login: user.login }];
    }),
    repository: {
      id: repository.id,
      node_id: repository.nodeId,
      name: repository.name,
      full_name: `${installation.account.login}/${repository.name}`,
      owner: {
        id: installation.account.id,
        node_id: installation.account.nodeId,
        login: installation.account.login,
        type: installation.account.type,
      },
    },
  };

  return issue.pullRequest === true
    ? {
        ...item,
        pull_request: { html_url: url.replace("/issues/", "/pull/") },
      }
    : item;
};

const commentNode = (comment: FixtureComment) => ({
  id: `IC_${comment.id}`,
  body: comment.body,
  createdAt: comment.createdAt,
  author: { login: comment.authorLogin },
});

const updatedSince = (issue: FixtureIssue, since: string | null) =>
  since === null || since === "" || issue.updatedAt >= since;

const byUpdate = (a: FixtureIssue, b: FixtureIssue) =>
  a.updatedAt.localeCompare(b.updatedAt);

// REST

const listInstallations = (
  state: FakeGitHubState,
  request: HttpClientRequest.HttpClientRequest
) =>
  json(request, 200, {
    total_count: state.installations.length,
    installations: state.installations.map((installation) => ({
      id: installation.id,
      account: {
        id: installation.account.id,
        node_id: installation.account.nodeId,
        login: installation.account.login,
        type: installation.account.type,
      },
      repository_selection: "selected",
    })),
  });

const listRepositories = (
  state: FakeGitHubState,
  request: HttpClientRequest.HttpClientRequest,
  installationId: number
) => {
  const installation = state.installations.find(
    (candidate) => candidate.id === installationId
  );

  if (installation === undefined) {
    return json(request, 404, { message: "Not Found" });
  }

  return json(request, 200, {
    total_count: installation.repositories.length,
    repositories: installation.repositories.map((repository) => ({
      id: repository.id,
      node_id: repository.nodeId,
      name: repository.name,
      full_name: `${installation.account.login}/${repository.name}`,
      has_issues: true,
      archived: false,
    })),
  });
};

/** Whether an Issue's description or a Comment mentions the viewer. */
const mentionsViewer = (issue: FixtureIssue) =>
  [issue.body ?? "", ...issue.comments.map((comment) => comment.body)].some(
    (text) => text.includes(`@${viewer.login}`)
  );

/**
 * `GET /issues?filter=assigned` or `filter=mentioned`, across every
 * installation, oldest first or with `direction=desc` newest first.
 */
const listIssues = (
  state: FakeGitHubState,
  request: HttpClientRequest.HttpClientRequest,
  params: URLSearchParams
) => {
  const perPage = Number(params.get("per_page") ?? "30");
  const page = Number(params.get("page") ?? "1");
  const wanted = params.get("state") ?? "open";

  const mentioned = params.get("filter") === "mentioned";

  const ordered = state.issues
    .filter(
      (issue) =>
        (mentioned
          ? mentionsViewer(issue)
          : issue.assigneeIds.includes(viewer.id)) &&
        (wanted === "all" || issue.state === wanted) &&
        updatedSince(issue, params.get("since"))
    )
    .toSorted(byUpdate);

  const all =
    params.get("direction") === "desc" ? ordered.toReversed() : ordered;

  return json(
    request,
    200,
    all.slice((page - 1) * perPage, page * perPage).flatMap((issue) => {
      const item = restIssue(state, issue);

      return item === null ? [] : [item];
    })
  );
};

// GraphQL

const Variables = Schema.Record(Schema.String, Schema.Json);

const GraphQLRequest = Schema.fromJsonString(
  Schema.Struct({ query: Schema.String, variables: Variables })
);

type GraphQLRequest = typeof GraphQLRequest.Type;

interface Call {
  readonly request: HttpClientRequest.HttpClientRequest;
  readonly state: FakeGitHubState;
  readonly body: GraphQLRequest;
}

const data = (call: Call, value: Schema.JsonObject) =>
  json(call.request, 200, { data: value });

const notFound = (call: Call, id: string) =>
  json(call.request, 200, {
    data: null,
    errors: [
      {
        type: "NOT_FOUND",
        message: `Could not resolve to a node with the global id of '${id}'.`,
      },
    ],
  });

const decodeText = Schema.decodeUnknownOption(Schema.String);

const decodeTexts = Schema.decodeUnknownOption(Schema.Array(Schema.String));

/** A string variable, or null when it is missing or null. */
const text = (call: Call, name: string) =>
  Option.getOrNull(decodeText(call.body.variables[name]));

/** A list-of-strings variable, or null when it is missing. */
const texts = (call: Call, name: string) =>
  Option.getOrNull(decodeTexts(call.body.variables[name]));

const findIssue = (call: Call, id: string | null) =>
  call.state.issues.findIndex(
    (issue) => issue.nodeId === id && issue.pullRequest !== true
  );

/**
 * Applies `change` to the Issue `id` and answers with it under `field`, as
 * `issue`, or as `assignable` for the assignee mutations. Where the viewer
 * can't push, GitHub ignores an assignee change without an error.
 */
const mutate = (
  call: Call,
  field: string,
  change: (issue: FixtureIssue, at: string) => FixtureIssue,
  node: "issue" | "assignable" = "issue"
) =>
  Effect.gen(function* () {
    const id = text(call, "id");
    const at = findIssue(call, id);
    const issue = call.state.issues[at];

    if (issue === undefined) {
      return notFound(call, id ?? "");
    }

    const ignored =
      node === "assignable" && call.state.readOnly.includes(issue.repositoryId);

    const updated = ignored ? issue : change(issue, yield* nowIso);
    call.state.issues[at] = updated;

    return data(call, {
      [field]: { [node]: issueNode(call.state, updated) },
    });
  });

/** One Followed Source's page of Issues, as `Repository.issues` answers. */
const sourcePage = (
  call: Call,
  index: number,
  pageSize: number,
  states: readonly string[]
) => {
  const found = repositoryByNode(call.state, text(call, `r${index}`) ?? "");

  if (found === undefined) {
    return null;
  }

  const start = Number(text(call, `a${index}`) ?? "0");

  const all = call.state.issues
    .filter(
      (issue) =>
        issue.repositoryId === found.repository.id &&
        issue.pullRequest !== true &&
        states.includes(issue.state.toUpperCase()) &&
        updatedSince(issue, text(call, `s${index}`))
    )
    .toSorted(byUpdate);

  const hasNextPage = start + pageSize < all.length;

  return {
    issues: {
      nodes: all
        .slice(start, start + pageSize)
        .map((issue) => issueNode(call.state, issue)),
      pageInfo: {
        hasNextPage,
        endCursor: hasNextPage ? String(start + pageSize) : null,
      },
    },
  };
};

const operations = {
  Viewer: (call: Call) =>
    Effect.succeed(
      data(call, {
        viewer: { id: viewer.nodeId, login: viewer.login, name: viewer.name },
      })
    ),

  Pull: (call: Call) =>
    Effect.sync(() => {
      const pageSize = Number(
        /issues\(first: (?<size>\d+)/u.exec(call.body.query)?.groups?.size ??
          "25"
      );

      const wanted = texts(call, "states") ?? ["OPEN", "CLOSED"];

      const result: Record<string, Schema.Json> = {};
      const tracked = texts(call, "tracked");
      const latest = texts(call, "latest");

      if (latest !== null) {
        result.latest = latest.map((id) => {
          const issue = call.state.issues[findIssue(call, id)];

          return issue === undefined
            ? null
            : { id: issue.nodeId, comments: latestComments(issue) };
        });
      }

      if (tracked !== null) {
        result.tracked = tracked.map((id) => {
          const issue = call.state.issues[findIssue(call, id)];

          return issue === undefined ? null : issueNode(call.state, issue);
        });
      }

      for (let index = 0; `r${index}` in call.body.variables; index += 1) {
        result[`r${index}`] = sourcePage(call, index, pageSize, wanted);
      }

      return data(call, result);
    }),

  Detail: (call: Call) =>
    Effect.sync(() => {
      const issue = call.state.issues[findIssue(call, text(call, "id"))];

      return data(call, {
        node:
          issue === undefined
            ? null
            : {
                body: issue.body ?? "",
                comments: { nodes: issue.comments.map(commentNode) },
              },
      });
    }),

  Close: (call: Call) =>
    mutate(call, "closeIssue", (issue, at) => ({
      ...issue,
      state: "closed",
      stateReason:
        text(call, "reason") === "NOT_PLANNED" ? "not_planned" : "completed",
      updatedAt: at,
    })),

  Reopen: (call: Call) =>
    mutate(call, "reopenIssue", (issue, at) => ({
      ...issue,
      state: "open",
      stateReason: issue.state === "closed" ? "reopened" : issue.stateReason,
      updatedAt: at,
    })),

  Issue: (call: Call) =>
    Effect.sync(() => {
      const issue = call.state.issues[findIssue(call, text(call, "id"))];

      return data(call, {
        node: issue === undefined ? null : issueNode(call.state, issue),
      });
    }),

  Assign: (call: Call) => {
    const wanted = texts(call, "assigneeIds") ?? [];

    return mutate(
      call,
      "addAssigneesToAssignable",
      (issue, at) => {
        const added = users.flatMap((user) =>
          wanted.includes(user.nodeId) && !issue.assigneeIds.includes(user.id)
            ? [user.id]
            : []
        );

        return {
          ...issue,
          assigneeIds: [...issue.assigneeIds, ...added],
          updatedAt: at,
        };
      },
      "assignable"
    );
  },

  Unassign: (call: Call) => {
    const wanted = texts(call, "assigneeIds") ?? [];

    return mutate(
      call,
      "removeAssigneesFromAssignable",
      (issue, at) => ({
        ...issue,
        assigneeIds: issue.assigneeIds.filter(
          (id) => !wanted.includes(userNode(id) ?? "")
        ),
        updatedAt: at,
      }),
      "assignable"
    );
  },

  AddComment: (call: Call) =>
    Effect.gen(function* () {
      const id = text(call, "id");
      const at = findIssue(call, id);
      const issue = call.state.issues[at];

      if (issue === undefined) {
        return notFound(call, id ?? "");
      }

      const createdAt = yield* nowIso;

      const comment: FixtureComment = {
        id: 3_990_000_000 + call.state.nextId,
        body: text(call, "body") ?? "",
        createdAt,
        authorLogin: viewer.login,
      };

      call.state.nextId += 1;
      call.state.issues[at] = {
        ...issue,
        comments: [...issue.comments, comment],
        updatedAt: createdAt,
      };

      return data(call, {
        addComment: { commentEdge: { node: commentNode(comment) } },
      });
    }),

  CreateIssue: (call: Call) =>
    Effect.gen(function* () {
      const repositoryId = text(call, "repositoryId") ?? "";
      const found = repositoryByNode(call.state, repositoryId);

      if (found === undefined) {
        return notFound(call, repositoryId);
      }

      const numbers = call.state.issues
        .filter((issue) => issue.repositoryId === found.repository.id)
        .map((issue) => issue.number);

      const assignees = texts(call, "assigneeIds") ?? [];
      const serial = call.state.nextId;
      call.state.nextId += 1;

      const created: FixtureIssue = {
        id: 2_790_000_000 + serial,
        nodeId: `I_kwDOFake${serial}`,
        number: Math.max(0, ...numbers) + 1,
        repositoryId: found.repository.id,
        title: text(call, "title") ?? "",
        body: text(call, "body"),
        state: "open",
        stateReason: null,
        assigneeIds: users.flatMap((user) =>
          assignees.includes(user.nodeId) ? [user.id] : []
        ),
        updatedAt: yield* nowIso,
        comments: [],
      };

      call.state.issues.push(created);

      return data(call, {
        createIssue: { issue: issueNode(call.state, created) },
      });
    }),
};

const isOperation = (name: string): name is keyof typeof operations =>
  Object.hasOwn(operations, name);

const graphql = (
  state: FakeGitHubState,
  request: HttpClientRequest.HttpClientRequest
) =>
  Schema.decodeEffect(GraphQLRequest)(bodyText(request)).pipe(
    Effect.flatMap((body) => {
      const name =
        /^(?:query|mutation) (?<name>\w+)/u.exec(body.query)?.groups?.name ??
        "";

      return isOperation(name)
        ? operations[name]({ request, state, body })
        : Effect.succeed(
            json(request, 200, {
              errors: [{ message: `Unknown operation ${name}` }],
            })
          );
    }),
    Effect.catchTag("SchemaError", ({ message }) =>
      Effect.succeed(json(request, 400, { message }))
    )
  );

const tokenEndpoint = (
  state: FakeGitHubState,
  request: HttpClientRequest.HttpClientRequest
) =>
  Effect.gen(function* () {
    const digest = yield* Digest.Digest;
    const params = new URLSearchParams(bodyText(request));

    if (params.get("grant_type") === "refresh_token") {
      const refreshToken = params.get("refresh_token") ?? "";

      // A refresh token ending in ".revoked" stands for a revoked grant.
      if (
        !refreshToken.startsWith("fake-gh-refresh.") ||
        refreshToken.endsWith(".revoked")
      ) {
        return json(request, 200, { error: "bad_refresh_token" });
      }
    } else {
      const code = params.get("code") ?? "";
      const verifier = params.get("code_verifier") ?? "";

      const expected = Base64Url.encode(
        yield* digest.digest(Digest.sha256, new TextEncoder().encode(verifier))
      );

      if (code !== `fake-gh-code.${expected}`) {
        return json(request, 200, { error: "bad_verification_code" });
      }
    }

    state.tokenRequests += 1;

    return json(request, 200, {
      access_token: `fake-gh-access.${crypto.randomUUID()}`,
      expires_in: ACCESS_LIFETIME_SECONDS,
      refresh_token: `fake-gh-refresh.${crypto.randomUUID()}`,
      refresh_token_expires_in: 15_897_600,
      token_type: "bearer",
      scope: "",
    });
  });

const api = (
  state: FakeGitHubState,
  request: HttpClientRequest.HttpClientRequest,
  url: URL
) => {
  const token = (request.headers.authorization ?? "").replace("Bearer ", "");

  if (!token.startsWith("fake-gh-access.")) {
    return Effect.succeed(
      json(request, 401, {
        message: "Bad credentials",
        documentation_url: "https://docs.github.com/rest",
        status: "401",
      })
    );
  }

  if (url.href === GitHub.GRAPHQL_ENDPOINT) {
    return graphql(state, request);
  }

  const repositories =
    /^\/user\/installations\/(?<id>\d+)\/repositories$/u.exec(url.pathname);

  if (repositories !== null) {
    return Effect.succeed(
      listRepositories(state, request, Number(repositories.groups?.id))
    );
  }

  if (url.pathname === "/user/installations") {
    return Effect.succeed(listInstallations(state, request));
  }

  if (url.pathname === "/issues") {
    return Effect.succeed(listIssues(state, request, url.searchParams));
  }

  return Effect.succeed(json(request, 404, { message: "Not Found" }));
};

const route = (
  state: FakeGitHubState,
  request: HttpClientRequest.HttpClientRequest,
  url: URL
) => {
  if (url.href.startsWith(GitHub.TOKEN_ENDPOINT)) {
    return tokenEndpoint(state, request);
  }

  return url.origin === GitHub.API_ORIGIN
    ? api(state, request, url)
    : Effect.succeed(json(request, 404, { message: "Not Found" }));
};

/** An `HttpClient` that plays GitHub. */
export const httpClient = (state: FakeGitHubState) =>
  Effect.gen(function* () {
    const digest = yield* Digest.Digest;

    return HttpClient.make((request, url) =>
      Effect.provideService(route(state, request, url), Digest.Digest, digest)
    );
  });

/**
 * The consent screen the fake shows instead of GitHub's. Authorizing returns
 * to Padukan like GitHub would, with one grant that reaches both sample
 * installations.
 */
export const consentPage = (query: URLSearchParams): string => {
  const redirect = query.get("redirect_uri") ?? "/";
  const state = query.get("state") ?? "";

  const authorized = new URL(redirect);
  authorized.searchParams.set(
    "code",
    `fake-gh-code.${query.get("code_challenge") ?? ""}`
  );
  authorized.searchParams.set("state", state);

  const denied = new URL(redirect);
  denied.searchParams.set("error", "access_denied");
  denied.searchParams.set("state", state);

  const accounts = fixtureInstallations
    .map((installation) => `<li>${installation.account.login}</li>`)
    .join("");

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>Fake GitHub</title><style>body{font:14px system-ui;max-width:28rem;margin:4rem auto;padding:0 1rem}a{display:block;padding:.5rem 0}</style></head><body><h1>Fake GitHub</h1><p>This server uses a fake GitHub with sample data. The Padukan app is installed on these accounts:</p><ul>${accounts}</ul><p><a href="${authorized.href.replaceAll("&", "&amp;")}">Authorize as ${viewer.login}</a></p><p><a href="${denied.href.replaceAll("&", "&amp;")}">Cancel</a></p></body></html>`;
};

/**
 * The real GitHub Provider on top of the fake `HttpClient`. Only
 * `authorizeUrl` differs: it points at `consentPage`.
 */
export const make = (options: GitHub.GitHubOptions, state: FakeGitHubState) =>
  Effect.gen(function* () {
    const client = yield* httpClient(state);

    const provider = yield* GitHub.make(options).pipe(
      Effect.provideService(HttpClient.HttpClient, client)
    );

    return {
      ...provider,
      authorizeUrl: ({ state: oauthState, pkce }) =>
        Effect.sync(() => {
          const url = new URL(CONSENT_PATH, options.redirectUri);
          url.search = new URLSearchParams({
            redirect_uri: options.redirectUri.toString(),
            state: oauthState,
            code_challenge: pkce.challenge,
          }).toString();

          return url;
        }),
    } satisfies typeof provider;
  });

export const layer = (
  options: GitHub.GitHubOptions,
  state: FakeGitHubState = makeState()
) => Layer.effect(GitHub.GitHubProvider, make(options, state));

/** Options for the fake, which needs no real client id or secret. */
export const fakeOptions = (redirectUri: URL): GitHub.GitHubOptions => ({
  // Every sample account already has the app installed.
  appSlug: Option.none(),
  clientId: "fake-client",
  clientSecret: Redacted.make("fake-secret"),
  redirectUri,
});
