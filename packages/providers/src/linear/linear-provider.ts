import {
  ProviderAuthExpired,
  ProviderForbidden,
  ProviderNotFound,
  ProviderRateLimited,
  ProviderUnavailable,
} from "@padukan/domain";
import type { ProviderError, StatusCategory } from "@padukan/domain";
import {
  Context,
  DateTime,
  Duration,
  Effect,
  Layer,
  Option,
  Redacted,
  Schema,
} from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

import type {
  Provider,
  ProviderComment,
  IssueRelations,
  ProviderIssue,
  ProviderStatus,
  TokenSet,
} from "../provider";
import { MENTION_LIMIT } from "../provider";

export const AUTHORIZE_ENDPOINT = "https://linear.app/oauth/authorize";
export const TOKEN_ENDPOINT = "https://api.linear.app/oauth/token";
export const GRAPHQL_ENDPOINT = "https://api.linear.app/graphql";

/** Issues per page. Linear allows 250; a small page keeps decoding cheap. */
export const PAGE_SIZE = 50;

/** Linear `WorkflowState.type` → Status Category. See docs/providers.md. */
export const categoryOf = (type: string): StatusCategory => {
  switch (type) {
    case "triage":
    case "backlog": {
      return "backlog";
    }

    case "unstarted": {
      return "todo";
    }

    case "started": {
      return "in_progress";
    }

    case "completed": {
      return "done";
    }

    default: {
      return "canceled";
    }
  }
};

// GraphQL documents. Each selects only what Padukan stores or shows.

// \`comments(first: 1)\` is the newest Comment: Linear lists newest first with
// \`first\`.
const BASE_FIELDS = `id identifier title url updatedAt archivedAt trashed priority dueDate
team { id } assignee { id } state { id name type position }
comments(first: 1) { nodes { createdAt user { id } } }`;

/** The most sub-issues and inverse relations read per Issue (ADR 0018). */
export const CHILDREN_LIMIT = 25;
export const RELATIONS_LIMIT = 10;

/**
 * What blocks an Issue and its sub-issues (ADR 0018). For a \`blocks\`
 * relation in \`inverseRelations\`, \`issue\` blocks this one. Linear has no
 * counts, so each is a connection: about 2 complexity points a sub-issue
 * and 3 a relation, per Issue.
 */
const RELATION_FIELDS = `children(first: ${CHILDREN_LIMIT}) { nodes { state { type } } }
inverseRelations(first: ${RELATIONS_LIMIT}) { nodes { type issue { state { type } } } }`;

const ISSUE_FIELDS = `${BASE_FIELDS}
${RELATION_FIELDS}`;

const VIEWER_QUERY = `query Viewer { viewer { id name } organization { id name } }`;

const TEAMS_QUERY = `query Teams { teams(first: 100) { nodes { id key name } } }`;

/**
 * The pull. A pull's first page also reads the Issues that mention the
 * Identity, from its notifications, in the same request (ADR 0014).
 */
const pullQuery = (
  mentions: boolean
) => `query Pull($filter: IssueFilter, $after: String, $first: Int${mentions ? ", $mentions: NotificationFilter" : ""}) {
  issues(first: $first, after: $after, filter: $filter, includeArchived: true, sort: [{ updatedAt: { order: Ascending } }]) {
    nodes { ${ISSUE_FIELDS} }
    pageInfo { hasNextPage endCursor }
  }${
    mentions
      ? `
  mentions: notifications(first: ${MENTION_LIMIT}, filter: $mentions) {
    nodes { ... on IssueNotification { issue { ${BASE_FIELDS} } } }
  }`
      : ""
  }
}`;

/** The notification types of a mention in an Issue's description or a Comment. */
const MENTION_TYPES = ["issueMention", "issueCommentMention"];

const ISSUE_QUERY = `query Issue($id: String!) { issue(id: $id) { ${ISSUE_FIELDS} } }`;

const STATES_QUERY = `query States($id: String!) {
  issue(id: $id) { team { states(first: 100) { nodes { id name type position } } } }
}`;

const DETAIL_QUERY = `query Detail($id: String!) {
  issue(id: $id) {
    description
    comments(first: 100) { nodes { id body createdAt user { name } botActor { name } externalUser { name } } }
  }
}`;

const SET_STATUS_MUTATION = `mutation SetStatus($id: String!, $stateId: String!) {
  issueUpdate(id: $id, input: { stateId: $stateId }) { success issue { ${ISSUE_FIELDS} } }
}`;

const SET_ASSIGNEE_MUTATION = `mutation SetAssignee($id: String!, $assigneeId: String) {
  issueUpdate(id: $id, input: { assigneeId: $assigneeId }) { success issue { ${ISSUE_FIELDS} } }
}`;

const ADD_COMMENT_MUTATION = `mutation AddComment($issueId: String!, $body: String!) {
  commentCreate(input: { issueId: $issueId, body: $body }) {
    success comment { id body createdAt user { name } botActor { name } externalUser { name } }
  }
}`;

const CREATE_ISSUE_MUTATION = `mutation CreateIssue($teamId: String!, $title: String!, $description: String, $assigneeId: String) {
  issueCreate(input: { teamId: $teamId, title: $title, description: $description, assigneeId: $assigneeId }) {
    success issue { ${ISSUE_FIELDS} }
  }
}`;

// Response shapes

const StateNode = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  type: Schema.String,
  position: Schema.Finite,
});

const StateType = Schema.Struct({
  state: Schema.Struct({ type: Schema.String }),
});

const IssueNode = Schema.Struct({
  id: Schema.String,
  identifier: Schema.String,
  title: Schema.String,
  url: Schema.String,
  updatedAt: Schema.DateTimeUtcFromString,
  archivedAt: Schema.NullOr(Schema.String),
  trashed: Schema.optional(Schema.NullOr(Schema.Boolean)),
  priority: Schema.Finite,
  dueDate: Schema.NullOr(Schema.String),
  team: Schema.Struct({ id: Schema.String }),
  assignee: Schema.NullOr(Schema.Struct({ id: Schema.String })),
  state: StateNode,
  comments: Schema.Struct({
    nodes: Schema.Array(
      Schema.Struct({
        createdAt: Schema.DateTimeUtcFromString,
        // A bot or an integration has no user.
        user: Schema.NullOr(Schema.Struct({ id: Schema.String })),
      })
    ),
  }),
  // Left out of a mention's selection, to keep the pull's complexity down.
  children: Schema.optional(Schema.Struct({ nodes: Schema.Array(StateType) })),
  inverseRelations: Schema.optional(
    Schema.Struct({
      nodes: Schema.Array(
        Schema.Struct({ type: Schema.String, issue: StateType })
      ),
    })
  ),
});

const Named = Schema.NullOr(Schema.Struct({ name: Schema.String }));

const CommentNode = Schema.Struct({
  id: Schema.String,
  body: Schema.String,
  createdAt: Schema.DateTimeUtcFromString,
  user: Named,
  botActor: Schema.optional(Named),
  externalUser: Schema.optional(Named),
});

const ViewerData = Schema.Struct({
  viewer: Schema.Struct({ id: Schema.String, name: Schema.String }),
  organization: Schema.Struct({ id: Schema.String, name: Schema.String }),
});

const TeamsData = Schema.Struct({
  teams: Schema.Struct({
    nodes: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        key: Schema.String,
        name: Schema.String,
      })
    ),
  }),
});

const PullData = Schema.Struct({
  issues: Schema.Struct({
    nodes: Schema.Array(IssueNode),
    pageInfo: Schema.Struct({
      hasNextPage: Schema.Boolean,
      endCursor: Schema.NullOr(Schema.String),
    }),
  }),
  /** Another kind of notification has no `issue` here. */
  mentions: Schema.optional(
    Schema.Struct({
      nodes: Schema.Array(Schema.Struct({ issue: Schema.optional(IssueNode) })),
    })
  ),
});

const IssueData = Schema.Struct({ issue: Schema.NullOr(IssueNode) });

const StatesData = Schema.Struct({
  issue: Schema.NullOr(
    Schema.Struct({
      team: Schema.Struct({
        states: Schema.Struct({ nodes: Schema.Array(StateNode) }),
      }),
    })
  ),
});

const DetailData = Schema.Struct({
  issue: Schema.NullOr(
    Schema.Struct({
      description: Schema.NullOr(Schema.String),
      comments: Schema.Struct({ nodes: Schema.Array(CommentNode) }),
    })
  ),
});

const IssuePayload = Schema.Struct({
  success: Schema.Boolean,
  issue: Schema.NullOr(IssueNode),
});

const IssueUpdateData = Schema.Struct({ issueUpdate: IssuePayload });

const CreateIssueData = Schema.Struct({ issueCreate: IssuePayload });

const AddCommentData = Schema.Struct({
  commentCreate: Schema.Struct({
    success: Schema.Boolean,
    comment: CommentNode,
  }),
});

const GraphQLBody = Schema.Struct({
  data: Schema.optional(Schema.NullOr(Schema.Unknown)),
  errors: Schema.optional(
    Schema.Array(
      Schema.Struct({
        message: Schema.String,
        extensions: Schema.optional(
          Schema.Struct({
            code: Schema.optional(Schema.String),
            type: Schema.optional(Schema.String),
          })
        ),
      })
    )
  ),
});

const TokenResponse = Schema.Struct({
  access_token: Schema.String,
  expires_in: Schema.optional(Schema.Finite),
  refresh_token: Schema.optional(Schema.String),
});

const OAuthError = Schema.Struct({ error: Schema.String });

// Mapping

const toStatus = (state: typeof StateNode.Type): ProviderStatus => ({
  externalId: state.id,
  name: state.name,
  category: categoryOf(state.type),
  position: state.position,
});

/** Closed: Done, Canceled or a duplicate. */
const isClosed = (node: typeof StateType.Type) =>
  ["completed", "canceled", "duplicate"].includes(node.state.type);

/**
 * The open Issues that block it and its sub-issues' progress (ADR 0018).
 * None when the selection left them out.
 */
const relationsOf = (
  node: typeof IssueNode.Type
): Option.Option<IssueRelations> => {
  const { children, inverseRelations } = node;

  if (children === undefined || inverseRelations === undefined) {
    return Option.none();
  }

  return Option.some({
    blockedBy: inverseRelations.nodes.filter(
      (relation) => relation.type === "blocks" && !isClosed(relation.issue)
    ).length,
    subIssues:
      children.nodes.length === 0
        ? Option.none()
        : Option.some({
            closed: children.nodes.filter(isClosed).length,
            total: children.nodes.length,
          }),
  });
};

const toIssue = (
  node: typeof IssueNode.Type,
  identityExternalId: string
): ProviderIssue => ({
  externalId: node.id,
  sourceExternalId: node.team.id,
  key: node.identifier,
  title: node.title,
  url: Option.some(node.url),
  status: toStatus(node.state),
  assigneeExternalId: Option.fromNullishOr(node.assignee?.id),
  // Linear's 0 means "No priority".
  priority: node.priority === 0 ? Option.none() : Option.some(node.priority),
  dueOn: Option.fromNullishOr(node.dueDate),
  updatedAt: node.updatedAt,
  gone: node.archivedAt !== null || node.trashed === true,
  latestComment: Option.map(
    Option.fromUndefinedOr(node.comments.nodes[0]),
    (comment) => ({
      createdAt: comment.createdAt,
      byIdentity: comment.user?.id === identityExternalId,
    })
  ),
  relations: relationsOf(node),
});

const toComment = (node: typeof CommentNode.Type): ProviderComment => ({
  externalId: node.id,
  body: node.body,
  authorName:
    node.user?.name ??
    node.botActor?.name ??
    node.externalUser?.name ??
    "Someone",
  createdAt: node.createdAt,
});

const unavailable = (reason: string) => new ProviderUnavailable({ reason });

const retryAfter = (response: HttpClientResponse.HttpClientResponse) => {
  const seconds = Number(response.headers["retry-after"]);

  return Number.isFinite(seconds) && seconds > 0 ? seconds : 60;
};

const errorFromGraphQL = (
  errors: NonNullable<typeof GraphQLBody.Type.errors>,
  response: HttpClientResponse.HttpClientResponse
): ProviderError => {
  const codes = new Set(
    errors.map(
      (error) => error.extensions?.code ?? error.extensions?.type ?? ""
    )
  );

  const messages = errors.map((error) => error.message).join("; ");

  if (codes.has("RATELIMITED")) {
    return new ProviderRateLimited({ retryAfterSeconds: retryAfter(response) });
  }

  if (codes.has("AUTHENTICATION_ERROR")) {
    return new ProviderAuthExpired();
  }

  if (codes.has("FORBIDDEN")) {
    return new ProviderForbidden();
  }

  if (/not found/iu.test(messages)) {
    return new ProviderNotFound();
  }

  return unavailable(messages);
};

const unreadable = (response: HttpClientResponse.HttpClientResponse) =>
  unavailable(`Linear sent a response Padukan can't read (${response.status})`);

const mutatedIssue = (
  payload: typeof IssuePayload.Type,
  identityExternalId: string
) =>
  payload.success && payload.issue !== null
    ? Effect.succeed(toIssue(payload.issue, identityExternalId))
    : Effect.fail(unavailable("Linear did not apply the change"));

export interface LinearOptions {
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted;
  readonly redirectUri: URL;
}

const tokenSetOf = (
  body: typeof TokenResponse.Type,
  now: DateTime.Utc
): TokenSet => ({
  accessToken: Redacted.make(body.access_token),
  refreshToken: Option.map(
    Option.fromUndefinedOr(body.refresh_token),
    Redacted.make
  ),
  expiresAt: Option.map(Option.fromUndefinedOr(body.expires_in), (seconds) =>
    DateTime.addDuration(now, Duration.seconds(seconds))
  ),
});

/** The Linear Provider. It needs only an `HttpClient`. */
export const make = (options: LinearOptions) =>
  Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient;

    const send = (request: HttpClientRequest.HttpClientRequest) =>
      http
        .execute(request)
        .pipe(Effect.mapError((failure) => unavailable(failure.message)));

    const graphql = <T>(
      accessToken: Redacted.Redacted,
      query: string,
      variables: Schema.JsonObject,
      data: Schema.ConstraintDecoder<T>
    ) =>
      Effect.gen(function* () {
        const response = yield* send(
          HttpClientRequest.post(GRAPHQL_ENDPOINT).pipe(
            HttpClientRequest.bearerToken(Redacted.value(accessToken)),
            HttpClientRequest.acceptJson,
            HttpClientRequest.bodyJsonUnsafe({ query, variables })
          )
        );

        if (response.status === 401) {
          return yield* new ProviderAuthExpired();
        }

        if (response.status === 429) {
          return yield* new ProviderRateLimited({
            retryAfterSeconds: retryAfter(response),
          });
        }

        const body = yield* HttpClientResponse.schemaBodyJson(GraphQLBody)(
          response
        ).pipe(Effect.mapError(() => unreadable(response)));

        if (body.errors !== undefined && body.errors.length > 0) {
          return yield* errorFromGraphQL(body.errors, response);
        }

        if (response.status >= 400) {
          return yield* unavailable(`Linear answered ${response.status}`);
        }

        return yield* Schema.decodeUnknownEffect(data)(body.data).pipe(
          Effect.mapError(() => unreadable(response))
        );
      });

    const token = (params: Record<string, string>) =>
      Effect.gen(function* () {
        const response = yield* send(
          HttpClientRequest.post(TOKEN_ENDPOINT).pipe(
            HttpClientRequest.acceptJson,
            HttpClientRequest.bodyUrlParams({
              ...params,
              client_id: options.clientId,
              client_secret: Redacted.value(options.clientSecret),
            })
          )
        );

        if (response.status >= 400) {
          const refused = yield* HttpClientResponse.schemaBodyJson(OAuthError)(
            response
          ).pipe(Effect.option);

          return yield* Option.exists(
            refused,
            ({ error: code }) =>
              code === "invalid_grant" || code === "invalid_client"
          )
            ? new ProviderAuthExpired()
            : unavailable(`Linear answered ${response.status}`);
        }

        const body = yield* HttpClientResponse.schemaBodyJson(TokenResponse)(
          response
        ).pipe(Effect.mapError(() => unreadable(response)));

        return tokenSetOf(body, yield* DateTime.now);
      });

    const viewer = (accessToken: Redacted.Redacted) =>
      graphql(accessToken, VIEWER_QUERY, {}, ViewerData);

    const provider: Provider = {
      id: "linear",
      capabilities: { comments: true, create: true, statusModel: "workflow" },
      installUrl: Option.none(),

      authorizeUrl: ({ state, pkce }) =>
        Effect.sync(() => {
          const url = new URL(AUTHORIZE_ENDPOINT);
          url.search = new URLSearchParams({
            client_id: options.clientId,
            redirect_uri: options.redirectUri.toString(),
            response_type: "code",
            scope: "read,write",
            state,
            code_challenge: pkce.challenge,
            code_challenge_method: "S256",
            // One grant covers one workspace. Consent lets the User pick
            // another workspace when they connect a second one.
            prompt: "consent",
            actor: "user",
          }).toString();

          return url;
        }),

      exchangeCode: ({ code, pkce }) =>
        token({
          grant_type: "authorization_code",
          code,
          code_verifier: Redacted.value(pkce.verifier),
          redirect_uri: options.redirectUri.toString(),
        }),

      refresh: ({ refreshToken }) =>
        token({
          grant_type: "refresh_token",
          refresh_token: Redacted.value(refreshToken),
        }),

      discover: ({ accessToken }) =>
        Effect.map(viewer(accessToken), ({ organization }) => [
          {
            externalAccountId: organization.id,
            displayName: organization.name,
          },
        ]),

      identity: ({ accessToken }) =>
        Effect.map(viewer(accessToken), ({ viewer: user }) => ({
          externalId: user.id,
          name: user.name,
        })),

      listSources: (connection) =>
        Effect.map(
          graphql(connection.accessToken, TEAMS_QUERY, {}, TeamsData),
          ({ teams }) =>
            teams.nodes.map((team) => ({
              externalId: team.id,
              kind: "team" as const,
              name: team.name,
              key: Option.some(team.key),
            }))
        ),

      pull: (connection, request) => {
        const scope = {
          or: [
            { assignee: { id: { eq: connection.identityExternalId } } },
            ...(request.followed.length > 0
              ? [{ team: { id: { in: request.followed } } }]
              : []),
            ...(request.tracked.length > 0
              ? [{ id: { in: request.tracked } }]
              : []),
          ],
        };

        const filter = Option.match(request.since, {
          // The first pull skips finished work; later pulls see every change.
          onNone: () => ({
            ...scope,
            state: { type: { nin: ["completed", "canceled", "duplicate"] } },
          }),
          // Linear doesn't document whether a new Comment moves `updatedAt`,
          // so an Issue with a Comment newer than `since` matches too.
          onSome: (since) => {
            const after = { gt: DateTime.formatIso(since) };

            return {
              ...scope,
              and: [
                {
                  or: [
                    { updatedAt: after },
                    { comments: { some: { createdAt: after } } },
                  ],
                },
              ],
            };
          },
        });

        const firstPage = Option.isNone(request.page);

        const mentions = Option.match(request.since, {
          onNone: () => ({ type: { in: MENTION_TYPES } }),
          onSome: (since) => ({
            type: { in: MENTION_TYPES },
            createdAt: { gt: DateTime.formatIso(since) },
          }),
        });

        const page = {
          filter,
          first: PAGE_SIZE,
          after: Option.getOrNull(request.page),
        };

        // The query declares $mentions on the first page only.
        const variables = firstPage ? { ...page, mentions } : page;

        return Effect.map(
          graphql(
            connection.accessToken,
            pullQuery(firstPage),
            variables,
            PullData
          ),
          (data) => ({
            issues: data.issues.nodes.map((node) =>
              toIssue(node, connection.identityExternalId)
            ),
            mentioned: (data.mentions?.nodes ?? []).flatMap(({ issue }) =>
              issue === undefined
                ? []
                : [toIssue(issue, connection.identityExternalId)]
            ),
            nextPage: data.issues.pageInfo.hasNextPage
              ? Option.fromNullishOr(data.issues.pageInfo.endCursor)
              : Option.none(),
          })
        );
      },

      get: (connection, issueExternalId) =>
        Effect.flatMap(
          graphql(
            connection.accessToken,
            ISSUE_QUERY,
            { id: issueExternalId },
            IssueData
          ),
          ({ issue }) =>
            issue === null
              ? Effect.fail(new ProviderNotFound())
              : Effect.succeed(toIssue(issue, connection.identityExternalId))
        ),

      statusOptions: (connection, issueExternalId) =>
        Effect.flatMap(
          graphql(
            connection.accessToken,
            STATES_QUERY,
            { id: issueExternalId },
            StatesData
          ),
          ({ issue }) =>
            issue === null
              ? Effect.fail(new ProviderNotFound())
              : Effect.succeed(
                  issue.team.states.nodes
                    .map(toStatus)
                    .toSorted((a, b) => a.position - b.position)
                )
        ),

      detail: (connection, issueExternalId) =>
        Effect.flatMap(
          graphql(
            connection.accessToken,
            DETAIL_QUERY,
            { id: issueExternalId },
            DetailData
          ),
          ({ issue }) =>
            issue === null
              ? Effect.fail(new ProviderNotFound())
              : Effect.succeed({
                  description: Option.fromNullishOr(issue.description),
                  comments: issue.comments.nodes
                    .map(toComment)
                    .toSorted((a, b) =>
                      DateTime.Order(a.createdAt, b.createdAt)
                    ),
                })
        ),

      setStatus: (connection, issueExternalId, statusExternalId) =>
        Effect.flatMap(
          graphql(
            connection.accessToken,
            SET_STATUS_MUTATION,
            { id: issueExternalId, stateId: statusExternalId },
            IssueUpdateData
          ),
          ({ issueUpdate }) =>
            mutatedIssue(issueUpdate, connection.identityExternalId)
        ),

      setAssignee: (connection, issueExternalId, to) =>
        Effect.flatMap(
          graphql(
            connection.accessToken,
            SET_ASSIGNEE_MUTATION,
            {
              id: issueExternalId,
              // Linear holds one assignee; null leaves the Issue unassigned.
              assigneeId:
                to === "identity" ? connection.identityExternalId : null,
            },
            IssueUpdateData
          ),
          ({ issueUpdate }) =>
            mutatedIssue(issueUpdate, connection.identityExternalId)
        ),

      addComment: (connection, issueExternalId, body) =>
        Effect.flatMap(
          graphql(
            connection.accessToken,
            ADD_COMMENT_MUTATION,
            { issueId: issueExternalId, body },
            AddCommentData
          ),
          ({ commentCreate }) =>
            commentCreate.success
              ? Effect.succeed(toComment(commentCreate.comment))
              : Effect.fail(unavailable("Linear did not add the Comment"))
        ),

      createIssue: (connection, sourceExternalId, input) =>
        Effect.flatMap(
          graphql(
            connection.accessToken,
            CREATE_ISSUE_MUTATION,
            {
              teamId: sourceExternalId,
              title: input.title,
              description: Option.getOrNull(input.description),
              // A new Issue is assigned to the Identity, so it shows in My Issues.
              assigneeId: connection.identityExternalId,
            },
            CreateIssueData
          ),
          ({ issueCreate }) =>
            mutatedIssue(issueCreate, connection.identityExternalId)
        ),
    };

    return provider;
  });

/** The Linear Provider as a service, so its Layer can be swapped for the fake. */
export class LinearProvider extends Context.Service<LinearProvider, Provider>()(
  "@padukan/providers/LinearProvider"
) {}

export const layer = (options: LinearOptions) =>
  Layer.effect(LinearProvider, make(options));
