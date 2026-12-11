/**
 * A fake Linear behind the real Linear Provider code. It answers the token
 * endpoint and the GraphQL API from `linear-fixtures`, so everything above the
 * HTTP layer (decoding, error mapping, sync, Actions) runs the real code.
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
  FixtureIssue,
  FixtureState,
  FixtureWorkspace,
} from "./linear-fixtures";
import { workspaces as fixtureWorkspaces } from "./linear-fixtures";
import * as Linear from "./linear-provider";

/** Where the fake sends the browser instead of Linear's consent screen. */
export const CONSENT_PATH = "/api/fake/linear/consent";

const ACCESS_LIFETIME_SECONDS = 24 * 60 * 60;

interface Workspace extends Omit<FixtureWorkspace, "issues"> {
  issues: FixtureIssue[];
}

/** The fake's mutable state. Exposed so tests can inspect and change it. */
export interface FakeLinearState {
  readonly workspaces: readonly Workspace[];
  /** How many times each grant was exchanged or refreshed. */
  tokenRequests: number;
}

export const makeState = (): FakeLinearState => ({
  workspaces: fixtureWorkspaces.map((workspace) => ({
    ...workspace,
    issues: [...workspace.issues],
  })),
  tokenRequests: 0,
});

/** Sends `body` as JSON, the way Linear answers. */
const json = (
  request: HttpClientRequest.HttpClientRequest,
  status: number,
  body: Schema.JsonObject
) => HttpClientResponse.fromWeb(request, Response.json(body, { status }));

const bodyText = (request: HttpClientRequest.HttpClientRequest) =>
  request.body._tag === "Uint8Array"
    ? new TextDecoder().decode(request.body.body)
    : "";

/** Tokens carry the workspace index, so any isolate can read them. */
const tokenFor = (kind: "access" | "refresh", workspace: number) =>
  `fake-${kind}.${workspace}.${crypto.randomUUID()}`;

const workspaceOf = (
  state: FakeLinearState,
  kind: "access" | "refresh" | "code",
  token: string
): Option.Option<number> => {
  const [prefix, index] = token.split(".");
  const workspace = Number(index);

  return prefix === `fake-${kind}` &&
    Number.isInteger(workspace) &&
    state.workspaces[workspace] !== undefined
    ? Option.some(workspace)
    : Option.none();
};

/** A workflow state as plain JSON; `null` for a state that doesn't exist. */
const stateNode = (state: FixtureState | undefined) =>
  state === undefined
    ? null
    : {
        id: state.id,
        name: state.name,
        type: state.type,
        position: state.position,
      };

const teamOf = (workspace: Workspace, issue: FixtureIssue) =>
  workspace.teams.find((candidate) => candidate.id === issue.teamId);

/** An Issue's Workflow State type, as `state { type }` selects it. */
const stateTypeOf = (
  workspace: Workspace,
  issue: FixtureIssue | undefined
) => ({
  state: {
    type:
      issue === undefined
        ? "unstarted"
        : (teamOf(workspace, issue)?.states.find(
            (candidate) => candidate.id === issue.stateId
          )?.type ?? "unstarted"),
  },
});

/** `children` and `inverseRelations`, as the real selection reads them. */
const relationNodes = (workspace: Workspace, issue: FixtureIssue) => ({
  children: {
    nodes: workspace.issues
      .filter((candidate) => candidate.parentId === issue.id)
      .map((child) => stateTypeOf(workspace, child)),
  },
  inverseRelations: {
    nodes: (issue.blockedBy ?? []).map((id) => ({
      type: "blocks",
      issue: stateTypeOf(
        workspace,
        workspace.issues.find((candidate) => candidate.id === id)
      ),
    })),
  },
});

const issueNode = (workspace: Workspace, issue: FixtureIssue) => {
  const team = teamOf(workspace, issue);
  const key = `${team?.key ?? "?"}-${issue.number}`;

  return {
    id: issue.id,
    identifier: key,
    title: issue.title,
    url: `https://linear.app/${workspace.organization.urlKey}/issue/${key}`,
    updatedAt: issue.updatedAt,
    archivedAt: issue.archivedAt,
    trashed: null,
    priority: issue.priority,
    dueDate: issue.dueDate,
    team: { id: issue.teamId },
    assignee: issue.assigneeId === null ? null : { id: issue.assigneeId },
    state: stateNode(
      team?.states.find((candidate) => candidate.id === issue.stateId)
    ),
    // `comments(first: 1)`: the newest one.
    comments: {
      nodes: newestFirst(issue.comments)
        .slice(0, 1)
        .map((comment) => ({
          createdAt: comment.createdAt,
          user: { id: comment.userId },
        })),
    },
    ...relationNodes(workspace, issue),
  };
};

type FakeComment = FixtureIssue["comments"][number];

const newestFirst = (comments: readonly FakeComment[]) =>
  comments.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));

const userName = (workspace: Workspace, id: string) =>
  [workspace.viewer, ...workspace.others].find((user) => user.id === id)
    ?.name ?? "Someone";

const commentNode = (workspace: Workspace, comment: FakeComment) => ({
  id: comment.id,
  body: comment.body,
  createdAt: comment.createdAt,
  user: { name: userName(workspace, comment.userId) },
  botActor: null,
  externalUser: null,
});

// The variables each operation of `Linear` sends, parsed like a server would.

const Ids = Schema.Array(Schema.String);

/** The subset of Linear's `IssueFilter` that `Linear.pull` sends. */
const PullFilter = Schema.Struct({
  or: Schema.optional(
    Schema.Array(
      Schema.Struct({
        assignee: Schema.optional(
          Schema.Struct({ id: Schema.Struct({ eq: Schema.String }) })
        ),
        id: Schema.optional(Schema.Struct({ in: Ids })),
        team: Schema.optional(
          Schema.Struct({ id: Schema.Struct({ in: Ids }) })
        ),
      })
    )
  ),
  updatedAt: Schema.optional(Schema.Struct({ gt: Schema.String })),
  /** Changed after a time: updated, or with a newer Comment. */
  and: Schema.optional(
    Schema.Array(
      Schema.Struct({
        or: Schema.Array(
          Schema.Struct({
            updatedAt: Schema.optional(Schema.Struct({ gt: Schema.String })),
            comments: Schema.optional(
              Schema.Struct({
                some: Schema.Struct({
                  createdAt: Schema.Struct({ gt: Schema.String }),
                }),
              })
            ),
          })
        ),
      })
    )
  ),
  state: Schema.optional(Schema.Struct({ type: Schema.Struct({ nin: Ids }) })),
});

type PullFilter = typeof PullFilter.Type;

/** The subset of Linear's `NotificationFilter` that `Linear.pull` sends. */
const NotificationFilter = Schema.Struct({
  type: Schema.Struct({ in: Ids }),
  createdAt: Schema.optional(Schema.Struct({ gt: Schema.String })),
});

const PullVariables = Schema.Struct({
  filter: PullFilter,
  first: Schema.Finite,
  after: Schema.NullOr(Schema.String),
  mentions: Schema.optional(NotificationFilter),
});

/** The `mentions` alias: the viewer's notifications, newest first. */
const mentionNodes = (
  workspace: Workspace,
  filter: typeof NotificationFilter.Type
) =>
  workspace.notifications
    .filter(
      (notification) =>
        filter.type.in.includes(notification.type) &&
        notification.createdAt > (filter.createdAt?.gt ?? "")
    )
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))
    .flatMap((notification) => {
      const issue = workspace.issues.find(
        (candidate) => candidate.id === notification.issueId
      );

      return issue === undefined
        ? []
        : [{ issue: issueNode(workspace, issue) }];
    });

const IdVariables = Schema.Struct({ id: Schema.String });

const SetStatusVariables = Schema.Struct({
  id: Schema.String,
  stateId: Schema.String,
});

const SetAssigneeVariables = Schema.Struct({
  id: Schema.String,
  assigneeId: Schema.NullOr(Schema.String),
});

const AddCommentVariables = Schema.Struct({
  issueId: Schema.String,
  body: Schema.String,
});

const CreateIssueVariables = Schema.Struct({
  teamId: Schema.String,
  title: Schema.String,
  description: Schema.NullOr(Schema.String),
  assigneeId: Schema.NullOr(Schema.String),
});

const GraphQLRequest = Schema.fromJsonString(
  Schema.Struct({ query: Schema.String, variables: Schema.Json })
);

type GraphQLRequest = typeof GraphQLRequest.Type;

const inScope = (issue: FixtureIssue, filter: PullFilter) =>
  filter.or === undefined ||
  filter.or.some(
    (branch) =>
      branch.assignee?.id.eq === issue.assigneeId ||
      (branch.id?.in.includes(issue.id) ?? false) ||
      (branch.team?.id.in.includes(issue.teamId) ?? false)
  );

const matches = (
  workspace: Workspace,
  issue: FixtureIssue,
  filter: PullFilter
) => {
  const changed =
    (filter.updatedAt === undefined || issue.updatedAt > filter.updatedAt.gt) &&
    (filter.and ?? []).every((part) =>
      part.or.some(
        (branch) =>
          (branch.updatedAt !== undefined &&
            issue.updatedAt > branch.updatedAt.gt) ||
          (branch.comments !== undefined &&
            issue.comments.some(
              (comment) =>
                comment.createdAt > (branch.comments?.some.createdAt.gt ?? "")
            ))
      )
    );

  const stateType = teamOf(workspace, issue)?.states.find(
    (state) => state.id === issue.stateId
  )?.type;

  const allowedState =
    filter.state === undefined ||
    stateType === undefined ||
    !filter.state.type.nin.includes(stateType);

  return inScope(issue, filter) && changed && allowedState;
};

const nowIso = Effect.map(DateTime.now, DateTime.formatIso);

interface Call {
  readonly request: HttpClientRequest.HttpClientRequest;
  readonly workspace: Workspace;
  readonly body: GraphQLRequest;
}

const data = (call: Call, value: Schema.JsonObject) =>
  json(call.request, 200, { data: value });

const inputError = (call: Call, message: string) =>
  json(call.request, 200, {
    data: null,
    errors: [{ message, extensions: { code: "INVALID_INPUT" } }],
  });

const variables = <A>(schema: Schema.ConstraintDecoder<A>, call: Call) =>
  Schema.decodeUnknownEffect(schema)(call.body.variables);

const findIssue = (call: Call, id: string) =>
  call.workspace.issues.findIndex((issue) => issue.id === id);

const operations = {
  Viewer: (call: Call) =>
    Effect.succeed(
      data(call, {
        viewer: {
          id: call.workspace.viewer.id,
          name: call.workspace.viewer.name,
        },
        organization: {
          id: call.workspace.organization.id,
          name: call.workspace.organization.name,
        },
      })
    ),

  Teams: (call: Call) =>
    Effect.succeed(
      data(call, {
        teams: {
          nodes: call.workspace.teams.map(({ id, key, name }) => ({
            id,
            key,
            name,
          })),
        },
      })
    ),

  Pull: (call: Call) =>
    Effect.map(variables(PullVariables, call), (pull) => {
      const { filter, first, after } = pull;
      const start = after === null ? 0 : Number(after);

      const all = call.workspace.issues
        .filter((issue) => matches(call.workspace, issue, filter))
        .toSorted((a, b) => a.updatedAt.localeCompare(b.updatedAt));

      const hasNextPage = start + first < all.length;

      const issues = {
        issues: {
          nodes: all
            .slice(start, start + first)
            .map((issue) => issueNode(call.workspace, issue)),
          pageInfo: {
            hasNextPage,
            endCursor: hasNextPage ? String(start + first) : null,
          },
        },
      };

      return data(
        call,
        pull.mentions === undefined
          ? issues
          : {
              ...issues,
              mentions: { nodes: mentionNodes(call.workspace, pull.mentions) },
            }
      );
    }),

  // Linear answers an unknown id with an error, not a null Issue.
  Issue: (call: Call) =>
    Effect.map(variables(IdVariables, call), ({ id }) => {
      const issue = call.workspace.issues[findIssue(call, id)];

      return issue === undefined
        ? inputError(call, "Entity not found: Issue")
        : data(call, { issue: issueNode(call.workspace, issue) });
    }),

  States: (call: Call) =>
    Effect.map(variables(IdVariables, call), ({ id }) => {
      const issue = call.workspace.issues[findIssue(call, id)];

      const team =
        issue === undefined ? undefined : teamOf(call.workspace, issue);

      return data(call, {
        issue:
          team === undefined
            ? null
            : { team: { states: { nodes: team.states.map(stateNode) } } },
      });
    }),

  Detail: (call: Call) =>
    Effect.map(variables(IdVariables, call), ({ id }) => {
      const issue = call.workspace.issues[findIssue(call, id)];

      return data(call, {
        issue:
          issue === undefined
            ? null
            : {
                description: issue.description,
                comments: {
                  nodes: issue.comments.map((comment) =>
                    commentNode(call.workspace, comment)
                  ),
                },
              },
      });
    }),

  SetStatus: (call: Call) =>
    Effect.gen(function* () {
      const { id, stateId } = yield* variables(SetStatusVariables, call);
      const at = findIssue(call, id);
      const issue = call.workspace.issues[at];

      if (issue === undefined) {
        return inputError(call, "Entity not found: Issue");
      }

      const team = teamOf(call.workspace, issue);

      if (team?.states.some((state) => state.id === stateId) !== true) {
        return inputError(call, "Argument Validation Error: stateId");
      }

      const updated = { ...issue, stateId, updatedAt: yield* nowIso };
      call.workspace.issues[at] = updated;

      return data(call, {
        issueUpdate: {
          success: true,
          issue: issueNode(call.workspace, updated),
        },
      });
    }),

  SetAssignee: (call: Call) =>
    Effect.gen(function* () {
      const { id, assigneeId } = yield* variables(SetAssigneeVariables, call);
      const at = findIssue(call, id);
      const issue = call.workspace.issues[at];

      if (issue === undefined) {
        return inputError(call, "Entity not found: Issue");
      }

      const updated = { ...issue, assigneeId, updatedAt: yield* nowIso };
      call.workspace.issues[at] = updated;

      return data(call, {
        issueUpdate: {
          success: true,
          issue: issueNode(call.workspace, updated),
        },
      });
    }),

  AddComment: (call: Call) =>
    Effect.gen(function* () {
      const { issueId, body } = yield* variables(AddCommentVariables, call);
      const at = findIssue(call, issueId);
      const issue = call.workspace.issues[at];

      if (issue === undefined) {
        return inputError(call, "Entity not found: Issue");
      }

      const createdAt = yield* nowIso;

      const comment = {
        id: crypto.randomUUID(),
        body,
        createdAt,
        userId: call.workspace.viewer.id,
      };

      // Linear doesn't document that a Comment moves the Issue's
      // `updatedAt`, so the fake leaves it, and sync must find the Comment.
      call.workspace.issues[at] = {
        ...issue,
        comments: [...issue.comments, comment],
      };

      return data(call, {
        commentCreate: {
          success: true,
          comment: commentNode(call.workspace, comment),
        },
      });
    }),

  CreateIssue: (call: Call) =>
    Effect.gen(function* () {
      const input = yield* variables(CreateIssueVariables, call);

      const team = call.workspace.teams.find(
        (candidate) => candidate.id === input.teamId
      );

      if (team === undefined) {
        return inputError(call, "Entity not found: Team");
      }

      const numbers = call.workspace.issues
        .filter((issue) => issue.teamId === team.id)
        .map((issue) => issue.number);

      const created: FixtureIssue = {
        id: crypto.randomUUID(),
        number: Math.max(0, ...numbers) + 1,
        teamId: team.id,
        title: input.title,
        description: input.description,
        stateId:
          team.states.find((state) => state.type === "unstarted")?.id ?? "",
        assigneeId: input.assigneeId,
        priority: 0,
        dueDate: null,
        updatedAt: yield* nowIso,
        archivedAt: null,
        comments: [],
      };

      call.workspace.issues.push(created);

      return data(call, {
        issueCreate: {
          success: true,
          issue: issueNode(call.workspace, created),
        },
      });
    }),
};

const isOperation = (name: string): name is keyof typeof operations =>
  Object.hasOwn(operations, name);

const graphql = (
  state: FakeLinearState,
  request: HttpClientRequest.HttpClientRequest
) => {
  const token = (request.headers.authorization ?? "").replace("Bearer ", "");

  const workspace = Option.flatMap(
    workspaceOf(state, "access", token),
    (index) => Option.fromUndefinedOr(state.workspaces[index])
  );

  if (Option.isNone(workspace)) {
    return Effect.succeed(
      json(request, 200, {
        errors: [
          {
            message: "Authentication required, not authenticated",
            extensions: { code: "AUTHENTICATION_ERROR" },
          },
        ],
      })
    );
  }

  return Schema.decodeEffect(GraphQLRequest)(bodyText(request)).pipe(
    Effect.flatMap((body) => {
      const name =
        /^(?:query|mutation) (?<name>\w+)/u.exec(body.query)?.groups?.name ??
        "";

      return isOperation(name)
        ? operations[name]({ request, workspace: workspace.value, body })
        : Effect.succeed(
            json(request, 400, {
              errors: [{ message: `Unknown operation ${name}` }],
            })
          );
    }),
    Effect.catchTag("SchemaError", ({ message }) =>
      Effect.succeed(json(request, 400, { errors: [{ message }] }))
    )
  );
};

const tokenEndpoint = (
  state: FakeLinearState,
  request: HttpClientRequest.HttpClientRequest
) =>
  Effect.gen(function* () {
    const digest = yield* Digest.Digest;
    const params = new URLSearchParams(bodyText(request));
    const invalidGrant = json(request, 400, { error: "invalid_grant" });
    let workspace: Option.Option<number> = Option.none();

    if (params.get("grant_type") === "authorization_code") {
      const code = params.get("code") ?? "";
      const verifier = params.get("code_verifier") ?? "";
      const challenge = code.split(".")[2] ?? "";

      const expected = Base64Url.encode(
        yield* digest.digest(Digest.sha256, new TextEncoder().encode(verifier))
      );

      if (challenge !== expected) {
        return invalidGrant;
      }

      workspace = workspaceOf(state, "code", code);
    } else if (params.get("grant_type") === "refresh_token") {
      const refreshToken = params.get("refresh_token") ?? "";
      // A refresh token ending in ".revoked" stands for a revoked grant.
      workspace = refreshToken.endsWith(".revoked")
        ? Option.none()
        : workspaceOf(state, "refresh", refreshToken);
    }

    if (Option.isNone(workspace)) {
      return invalidGrant;
    }

    state.tokenRequests += 1;

    return json(request, 200, {
      access_token: tokenFor("access", workspace.value),
      refresh_token: tokenFor("refresh", workspace.value),
      expires_in: ACCESS_LIFETIME_SECONDS,
      token_type: "Bearer",
      scope: "read write",
    });
  });

const route = (
  state: FakeLinearState,
  request: HttpClientRequest.HttpClientRequest,
  url: URL
) => {
  if (url.href === Linear.TOKEN_ENDPOINT) {
    return tokenEndpoint(state, request);
  }

  if (url.href === Linear.GRAPHQL_ENDPOINT) {
    return graphql(state, request);
  }

  return Effect.succeed(json(request, 404, {}));
};

/** An `HttpClient` that plays Linear. */
export const httpClient = (state: FakeLinearState) =>
  Effect.gen(function* () {
    const digest = yield* Digest.Digest;

    return HttpClient.make((request, url) =>
      Effect.provideService(route(state, request, url), Digest.Digest, digest)
    );
  });

/**
 * The consent screen the fake shows instead of Linear's. Each link picks one
 * fixture workspace and returns to Padukan like Linear would.
 */
export const consentPage = (query: URLSearchParams): string => {
  const redirect = query.get("redirect_uri") ?? "/";

  const links = fixtureWorkspaces
    .map((workspace, index) => {
      const target = new URL(redirect);
      target.searchParams.set(
        "code",
        `fake-code.${index}.${query.get("code_challenge") ?? ""}`
      );
      target.searchParams.set("state", query.get("state") ?? "");

      return `<li><a href="${target.href.replaceAll("&", "&amp;")}">${workspace.organization.name}</a></li>`;
    })
    .join("");

  const denied = new URL(redirect);
  denied.searchParams.set("error", "access_denied");
  denied.searchParams.set("state", query.get("state") ?? "");

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>Fake Linear</title><style>body{font:14px system-ui;max-width:28rem;margin:4rem auto;padding:0 1rem}a{display:block;padding:.5rem 0}</style></head><body><h1>Fake Linear</h1><p>This server uses a fake Linear with sample data. Pick a workspace to connect.</p><ul>${links}</ul><p><a href="${denied.href.replaceAll("&", "&amp;")}">Cancel</a></p></body></html>`;
};

/**
 * The real Linear Provider on top of the fake `HttpClient`. Only
 * `authorizeUrl` differs: it points at `consentPage`.
 */
export const make = (options: Linear.LinearOptions, state: FakeLinearState) =>
  Effect.gen(function* () {
    const client = yield* httpClient(state);

    const provider = yield* Linear.make(options).pipe(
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
  options: Linear.LinearOptions,
  state: FakeLinearState = makeState()
) => Layer.effect(Linear.LinearProvider, make(options, state));

/** Options for the fake, which needs no real client id or secret. */
export const fakeOptions = (redirectUri: URL): Linear.LinearOptions => ({
  clientId: "fake-client",
  clientSecret: Redacted.make("fake-secret"),
  redirectUri,
});
