import {
  ProviderAuthExpired,
  ProviderForbidden,
  ProviderNotFound,
  ProviderRateLimited,
  ProviderUnavailable,
} from "@padukan/domain";
import type { ProviderError } from "@padukan/domain";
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
  LatestComment,
  Provider,
  ProviderComment,
  ProviderConnection,
  IssueRelations,
  ProviderIssue,
  ProviderStatus,
  PullPage,
  PullRequest,
  TokenSet,
} from "../provider";
import { MENTION_LIMIT } from "../provider";

export const AUTHORIZE_ENDPOINT = "https://github.com/login/oauth/authorize";
export const TOKEN_ENDPOINT = "https://github.com/login/oauth/access_token";
export const API_ORIGIN = "https://api.github.com";
export const GRAPHQL_ENDPOINT = `${API_ORIGIN}/graphql`;

/** The REST API version Padukan is written against. */
export const API_VERSION = "2026-03-10";

/** Assigned Issues per REST page. */
export const PAGE_SIZE = 50;

/** Issues per Followed Source per GraphQL page. */
export const SOURCE_PAGE_SIZE = 25;

/** Repositories per page when listing Sources, and how many pages at most. */
const REPOSITORY_PAGE_SIZE = 100;
const MAX_REPOSITORY_PAGES = 5;

/** A page boundary is re-read from one second earlier, so ties aren't lost. */
const TIE_MARGIN = Duration.seconds(1);

// Statuses. GitHub has open and closed, and a reason for closing. Native
// issue statuses are in public preview (2026-11-23), so they aren't used yet.

const OPEN: ProviderStatus = {
  externalId: "open",
  name: "Open",
  category: "todo",
  position: 0,
};

const COMPLETED: ProviderStatus = {
  externalId: "completed",
  name: "Closed",
  category: "done",
  position: 1,
};

const NOT_PLANNED: ProviderStatus = {
  externalId: "not_planned",
  name: "Not planned",
  category: "canceled",
  position: 2,
};

const DUPLICATE: ProviderStatus = {
  externalId: "duplicate",
  name: "Duplicate",
  category: "canceled",
  position: 3,
};

/**
 * The Statuses an Issue can move to. Closing as a duplicate needs the
 * original Issue, so it is only shown, never offered.
 */
export const STATUS_OPTIONS: readonly ProviderStatus[] = [
  OPEN,
  COMPLETED,
  NOT_PLANNED,
];

/** `state` and `state_reason`, in either API's spelling, → Status. */
export const statusOf = (
  state: string,
  reason: string | null | undefined
): ProviderStatus => {
  if (state.toLowerCase() === "open") {
    return OPEN;
  }

  const closedAs = reason?.toLowerCase();

  if (closedAs === "not_planned") {
    return NOT_PLANNED;
  }

  return closedAs === "duplicate" ? DUPLICATE : COMPLETED;
};

// GraphQL documents. Each selects only what Padukan stores or shows.

/** An Issue's newest Comment. A bot's author isn't a User, so it has no id. */
const LATEST_COMMENT_FIELDS =
  "comments(last: 1) { nodes { createdAt author { ... on User { id } } } }";

/**
 * What blocks an Issue and its sub-issues (ADR 0018). Both are objects, not
 * connections, so they cost no GraphQL points.
 */
const RELATION_FIELDS =
  "subIssuesSummary { total completed } issueDependenciesSummary { blockedBy }";

const ISSUE_FIELDS = `id number title url updatedAt state stateReason
repository { id name owner { id } } assignees(first: 10) { nodes { id } }
${LATEST_COMMENT_FIELDS} ${RELATION_FIELDS}`;

const COMMENT_FIELDS = "id body createdAt author { login }";

const VIEWER_QUERY = "query Viewer { viewer { id login name } }";

const DETAIL_QUERY = `query Detail($id: ID!) {
  node(id: $id) { ... on Issue { body comments(last: 100) { nodes { ${COMMENT_FIELDS} } } } }
}`;

const CLOSE_MUTATION = `mutation Close($id: ID!, $reason: IssueClosedStateReason!) {
  closeIssue(input: { issueId: $id, stateReason: $reason }) { issue { ${ISSUE_FIELDS} } }
}`;

const REOPEN_MUTATION = `mutation Reopen($id: ID!) {
  reopenIssue(input: { issueId: $id }) { issue { ${ISSUE_FIELDS} } }
}`;

const ISSUE_QUERY = `query Issue($id: ID!) {
  node(id: $id) { ... on Issue { ${ISSUE_FIELDS} } }
}`;

const ASSIGN_MUTATION = `mutation Assign($id: ID!, $assigneeIds: [ID!]!) {
  addAssigneesToAssignable(input: { assignableId: $id, assigneeIds: $assigneeIds }) {
    assignable { ... on Issue { ${ISSUE_FIELDS} } }
  }
}`;

const UNASSIGN_MUTATION = `mutation Unassign($id: ID!, $assigneeIds: [ID!]!) {
  removeAssigneesFromAssignable(input: { assignableId: $id, assigneeIds: $assigneeIds }) {
    assignable { ... on Issue { ${ISSUE_FIELDS} } }
  }
}`;

const ADD_COMMENT_MUTATION = `mutation AddComment($id: ID!, $body: String!) {
  addComment(input: { subjectId: $id, body: $body }) { commentEdge { node { ${COMMENT_FIELDS} } } }
}`;

const CREATE_ISSUE_MUTATION = `mutation CreateIssue($repositoryId: ID!, $title: String!, $body: String, $assigneeIds: [ID!]) {
  createIssue(input: { repositoryId: $repositoryId, title: $title, body: $body, assigneeIds: $assigneeIds }) {
    issue { ${ISSUE_FIELDS} }
  }
}`;

/**
 * One request for every Followed Source and the tracked Issues. Each Source
 * is its own alias, because each one pages on its own.
 */
const pullQuery = (sources: number, tracked: boolean, latest: boolean) => {
  const variables = ["$states: [IssueState!]"];
  const fields: string[] = [];

  // `GET /issues` has no Comments, so the assigned Issues' newest Comment
  // comes from here.
  if (latest) {
    variables.push("$latest: [ID!]!");
    fields.push(
      `latest: nodes(ids: $latest) { ... on Issue { id ${LATEST_COMMENT_FIELDS} } }`
    );
  }

  if (tracked) {
    variables.push("$tracked: [ID!]!");
    fields.push(
      `tracked: nodes(ids: $tracked) { ... on Issue { ${ISSUE_FIELDS} } }`
    );
  }

  for (let index = 0; index < sources; index += 1) {
    variables.push(
      `$r${index}: ID!`,
      `$s${index}: DateTime`,
      `$a${index}: String`
    );
    fields.push(
      `r${index}: node(id: $r${index}) { ... on Repository { issues(first: ${SOURCE_PAGE_SIZE}, after: $a${index}, orderBy: { field: UPDATED_AT, direction: ASC }, filterBy: { since: $s${index}, states: $states }) { nodes { ${ISSUE_FIELDS} } pageInfo { hasNextPage endCursor } } } }`
    );
  }

  return `query Pull(${variables.join(", ")}) { ${fields.join(" ")} }`;
};

// Response shapes

const LatestComments = Schema.Struct({
  nodes: Schema.Array(
    Schema.Struct({
      createdAt: Schema.DateTimeUtcFromString,
      author: Schema.NullOr(
        Schema.Struct({ id: Schema.optional(Schema.String) })
      ),
    })
  ),
});

/** The newest Comment of `comments(last: 1)`. */
const latestOf = (
  comments: typeof LatestComments.Type,
  identityExternalId: string
): Option.Option<LatestComment> =>
  Option.map(Option.fromUndefinedOr(comments.nodes.at(-1)), (comment) => ({
    createdAt: comment.createdAt,
    byIdentity: comment.author?.id === identityExternalId,
  }));

/** The `latest` alias of the pull: assigned Issues with their newest Comment. */
const LatestNodes = Schema.Array(
  Schema.NullOr(
    Schema.Union([
      Schema.Struct({ id: Schema.String, comments: LatestComments }),
      Schema.Struct({}),
    ])
  )
);

const decodeLatest = Schema.decodeUnknownOption(LatestNodes);

const IssueNode = Schema.Struct({
  id: Schema.String,
  number: Schema.Finite,
  title: Schema.String,
  url: Schema.String,
  updatedAt: Schema.DateTimeUtcFromString,
  state: Schema.String,
  stateReason: Schema.NullOr(Schema.String),
  repository: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    owner: Schema.Struct({ id: Schema.String }),
  }),
  assignees: Schema.Struct({
    nodes: Schema.Array(Schema.Struct({ id: Schema.String })),
  }),
  comments: LatestComments,
  subIssuesSummary: Schema.optional(
    Schema.Struct({ total: Schema.Finite, completed: Schema.Finite })
  ),
  // `blockedBy` counts the open Issues that block it; `totalBlockedBy`
  // counts closed ones too.
  issueDependenciesSummary: Schema.optional(
    Schema.Struct({ blockedBy: Schema.Finite })
  ),
});

type IssueNode = typeof IssueNode.Type;

const CommentNode = Schema.Struct({
  id: Schema.String,
  body: Schema.String,
  createdAt: Schema.DateTimeUtcFromString,
  author: Schema.NullOr(Schema.Struct({ login: Schema.String })),
});

const ViewerData = Schema.Struct({
  viewer: Schema.Struct({
    id: Schema.String,
    login: Schema.String,
    name: Schema.NullOr(Schema.String),
  }),
});

const DetailData = Schema.Struct({
  node: Schema.NullOr(
    Schema.Struct({
      body: Schema.optional(Schema.String),
      comments: Schema.optional(
        Schema.Struct({ nodes: Schema.Array(CommentNode) })
      ),
    })
  ),
});

const IssuePayload = Schema.Struct({ issue: IssueNode });

const CloseData = Schema.Struct({ closeIssue: IssuePayload });

const ReopenData = Schema.Struct({ reopenIssue: IssuePayload });

const CreateIssueData = Schema.Struct({ createIssue: IssuePayload });

/** `node(id:)` answers `{}` for a node that isn't an Issue. */
const IssueData = Schema.Struct({
  node: Schema.NullOr(Schema.Union([IssueNode, Schema.Struct({})])),
});

const AssignablePayload = Schema.Struct({ assignable: IssueNode });

const AssignData = Schema.Struct({
  addAssigneesToAssignable: AssignablePayload,
});

const UnassignData = Schema.Struct({
  removeAssigneesFromAssignable: AssignablePayload,
});

const AddCommentData = Schema.Struct({
  addComment: Schema.Struct({
    commentEdge: Schema.Struct({ node: CommentNode }),
  }),
});

const IssueConnection = Schema.Struct({
  nodes: Schema.Array(IssueNode),
  pageInfo: Schema.Struct({
    hasNextPage: Schema.Boolean,
    endCursor: Schema.NullOr(Schema.String),
  }),
});

/** A Followed Source in the pull: a repository, or null when it's gone. */
const SourceNode = Schema.NullOr(
  Schema.Struct({ issues: Schema.optional(IssueConnection) })
);

/** `nodes(ids:)` answers null for a deleted node and `{}` for a non-Issue. */
const TrackedNodes = Schema.Array(
  Schema.NullOr(Schema.Union([IssueNode, Schema.Struct({})]))
);

const decodeTracked = Schema.decodeUnknownOption(TrackedNodes);

const isIssueNode = Schema.is(IssueNode);

const decodeSourceNode = Schema.decodeUnknownOption(SourceNode);

const GraphQLBody = Schema.Struct({
  data: Schema.optional(Schema.NullOr(Schema.Unknown)),
  errors: Schema.optional(
    Schema.Array(
      Schema.Struct({
        message: Schema.String,
        type: Schema.optional(Schema.String),
      })
    )
  ),
});

const PullData = Schema.Record(Schema.String, Schema.Unknown);

/** An item of `GET /issues`. Pull requests carry a `pull_request` key. */
const RestIssue = Schema.Struct({
  node_id: Schema.String,
  number: Schema.Finite,
  title: Schema.String,
  html_url: Schema.String,
  updated_at: Schema.DateTimeUtcFromString,
  state: Schema.String,
  state_reason: Schema.optional(Schema.NullOr(Schema.String)),
  assignees: Schema.optional(
    Schema.NullOr(Schema.Array(Schema.Struct({ node_id: Schema.String })))
  ),
  pull_request: Schema.optional(Schema.Unknown),
  sub_issues_summary: Schema.optional(
    Schema.NullOr(
      Schema.Struct({ total: Schema.Finite, completed: Schema.Finite })
    )
  ),
  issue_dependencies_summary: Schema.optional(
    Schema.NullOr(Schema.Struct({ blocked_by: Schema.Finite }))
  ),
  repository: Schema.optional(
    Schema.Struct({
      node_id: Schema.String,
      name: Schema.String,
      owner: Schema.Struct({ node_id: Schema.String }),
    })
  ),
});

type RestIssue = typeof RestIssue.Type;

const RestIssues = Schema.Array(RestIssue);

const Account = Schema.Struct({
  node_id: Schema.String,
  login: Schema.optional(Schema.String),
  slug: Schema.optional(Schema.String),
  name: Schema.optional(Schema.NullOr(Schema.String)),
});

const Installations = Schema.Struct({
  installations: Schema.Array(
    Schema.Struct({ id: Schema.Finite, account: Schema.NullOr(Account) })
  ),
});

const Repositories = Schema.Struct({
  total_count: Schema.Finite,
  repositories: Schema.Array(
    Schema.Struct({
      node_id: Schema.String,
      name: Schema.String,
      has_issues: Schema.optional(Schema.Boolean),
    })
  ),
});

/** GitHub answers OAuth errors with 200 and an `error` field. */
const TokenResponse = Schema.Struct({
  access_token: Schema.optional(Schema.String),
  expires_in: Schema.optional(Schema.Finite),
  refresh_token: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
});

// The pull's page token: where each stream of Issues stands.

const Since = Schema.NullOr(Schema.String);

const PageToken = Schema.fromJsonString(
  Schema.Struct({
    /** The first pull of a Connection skips closed Issues. */
    openOnly: Schema.Boolean,
    /** Assigned Issues, from `GET /issues`; null once read to the end. */
    assigned: Schema.NullOr(
      Schema.Struct({ since: Since, page: Schema.Finite })
    ),
    /** Followed Sources still to read, by repository node id. */
    sources: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        since: Since,
        after: Schema.NullOr(Schema.String),
      })
    ),
    /** Tracked Issues not returned yet. */
    tracked: Schema.Array(Schema.String),
  })
);

type PageToken = typeof PageToken.Type;

const decodePageToken = Schema.decodeUnknownOption(PageToken);

const encodePageToken = Schema.encodeSync(PageToken);

// Mapping

/** The Identity's id when it is among the assignees, else the first one. */
const assigneeOf = (
  assignees: readonly string[],
  identityExternalId: string
): Option.Option<string> =>
  assignees.includes(identityExternalId)
    ? Option.some(identityExternalId)
    : Option.fromUndefinedOr(assignees[0]);

/**
 * What blocks it and its sub-issues' progress (ADR 0018), from the two
 * summaries. None when GitHub left either out.
 */
const relationsOf = (
  subIssues:
    | { readonly total: number; readonly completed: number }
    | null
    | undefined,
  blockedBy: number | undefined
): Option.Option<IssueRelations> =>
  subIssues === undefined || subIssues === null || blockedBy === undefined
    ? Option.none()
    : Option.some({
        blockedBy,
        subIssues:
          subIssues.total === 0
            ? Option.none()
            : Option.some({
                closed: subIssues.completed,
                total: subIssues.total,
              }),
      });

const fromNode = (
  node: IssueNode,
  connection: ProviderConnection
): ProviderIssue => ({
  externalId: node.id,
  sourceExternalId: node.repository.id,
  key: `${node.repository.name}#${node.number}`,
  title: node.title,
  url: Option.some(node.url),
  status: statusOf(node.state, node.stateReason),
  assigneeExternalId: assigneeOf(
    node.assignees.nodes.map((assignee) => assignee.id),
    connection.identityExternalId
  ),
  priority: Option.none(),
  dueOn: Option.none(),
  updatedAt: node.updatedAt,
  // Transferred to another account: it left this Connection.
  gone: node.repository.owner.id !== connection.externalAccountId,
  latestComment: latestOf(node.comments, connection.identityExternalId),
  relations: relationsOf(
    node.subIssuesSummary,
    node.issueDependenciesSummary?.blockedBy
  ),
});

const fromRest = (
  item: RestIssue,
  repository: NonNullable<RestIssue["repository"]>,
  connection: ProviderConnection
): ProviderIssue => ({
  externalId: item.node_id,
  sourceExternalId: repository.node_id,
  key: `${repository.name}#${item.number}`,
  title: item.title,
  url: Option.some(item.html_url),
  status: statusOf(item.state, item.state_reason),
  assigneeExternalId: assigneeOf(
    (item.assignees ?? []).map((assignee) => assignee.node_id),
    connection.identityExternalId
  ),
  priority: Option.none(),
  dueOn: Option.none(),
  updatedAt: item.updated_at,
  gone: false,
  // Read from GraphQL in the same page: see `pullQuery`.
  latestComment: Option.none(),
  relations: relationsOf(
    item.sub_issues_summary,
    item.issue_dependencies_summary?.blocked_by
  ),
});

const toComment = (node: typeof CommentNode.Type): ProviderComment => ({
  externalId: node.id,
  body: node.body,
  // A deleted account shows as "ghost" on GitHub.
  authorName: node.author?.login ?? "ghost",
  createdAt: node.createdAt,
});

const unavailable = (reason: string) => new ProviderUnavailable({ reason });

const unreadable = (response: HttpClientResponse.HttpClientResponse) =>
  unavailable(`GitHub sent a response Padukan can't read (${response.status})`);

/** Seconds until the limit resets: `retry-after`, else `x-ratelimit-reset`. */
const retryAfter = (
  response: HttpClientResponse.HttpClientResponse,
  now: DateTime.Utc
) => {
  const seconds = Number(response.headers["retry-after"]);

  if (Number.isFinite(seconds) && seconds > 0) {
    return seconds;
  }

  const reset = Number(response.headers["x-ratelimit-reset"]);
  const wait = Math.ceil(reset - DateTime.toEpochMillis(now) / 1000);

  return Number.isFinite(wait) && wait > 0 ? wait : 60;
};

const isRateLimited = (response: HttpClientResponse.HttpClientResponse) =>
  response.status === 429 ||
  (response.status === 403 &&
    (response.headers["x-ratelimit-remaining"] === "0" ||
      response.headers["retry-after"] !== undefined));

/** Maps an HTTP failure from either API to a Provider error. */
const errorFromStatus = (
  response: HttpClientResponse.HttpClientResponse,
  now: DateTime.Utc
): ProviderError => {
  if (response.status === 401) {
    return new ProviderAuthExpired();
  }

  if (isRateLimited(response)) {
    return new ProviderRateLimited({
      retryAfterSeconds: retryAfter(response, now),
    });
  }

  if (response.status === 403) {
    return new ProviderForbidden();
  }

  if (response.status === 404 || response.status === 410) {
    return new ProviderNotFound();
  }

  return unavailable(`GitHub answered ${response.status}`);
};

const errorFromGraphQL = (
  errors: NonNullable<typeof GraphQLBody.Type.errors>
): ProviderError => {
  const types = new Set(errors.map((error) => error.type ?? ""));

  if (types.has("RATE_LIMITED")) {
    return new ProviderRateLimited({ retryAfterSeconds: 60 });
  }

  if (types.has("FORBIDDEN")) {
    return new ProviderForbidden();
  }

  if (types.has("NOT_FOUND")) {
    return new ProviderNotFound();
  }

  return unavailable(errors.map((error) => error.message).join("; "));
};

export interface GitHubOptions {
  /** The app's URL name, such as `padukan-inbox`, for its install page. */
  readonly appSlug: Option.Option<string>;
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted;
  readonly redirectUri: URL;
}

const tokenSetOf = (
  accessToken: string,
  body: typeof TokenResponse.Type,
  now: DateTime.Utc
): TokenSet => ({
  accessToken: Redacted.make(accessToken),
  refreshToken: Option.map(
    Option.fromUndefinedOr(body.refresh_token),
    Redacted.make
  ),
  expiresAt: Option.map(Option.fromUndefinedOr(body.expires_in), (seconds) =>
    DateTime.addDuration(now, Duration.seconds(seconds))
  ),
});

const iso = (value: DateTime.Utc) => DateTime.formatIso(value);

/** One second before `at`, as GitHub reads `since`. */
const justBefore = (at: DateTime.Utc) =>
  iso(DateTime.subtractDuration(at, TIE_MARGIN));

const isAfter = (at: DateTime.Utc, since: string | null) =>
  since === null ||
  Option.match(DateTime.make(since), {
    onNone: () => true,
    onSome: (value) => DateTime.isGreaterThan(at, value),
  });

const firstPage = (request: PullRequest): PageToken => {
  const since = Option.getOrNull(Option.map(request.since, iso));

  return {
    openOnly: Option.isNone(request.since),
    assigned: { since, page: 1 },
    sources: request.followed.map((id) => ({ id, since, after: null })),
    tracked: [...request.tracked],
  };
};

/** What one stream of Issues read in this page. */
interface Read {
  readonly issues: readonly ProviderIssue[];
  /** The last `updatedAt` read, when the stream has more to read. */
  readonly more: Option.Option<DateTime.Utc>;
}

interface AssignedRead extends Read {
  readonly stream: NonNullable<PageToken["assigned"]>;
}

interface SourceRead extends Read {
  readonly source: PageToken["sources"][number];
  readonly endCursor: string | null;
}

/** The GitHub Provider. It needs only an `HttpClient`. */
export const make = (options: GitHubOptions) =>
  Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient;

    const send = (request: HttpClientRequest.HttpClientRequest) =>
      http
        .execute(
          request.pipe(
            HttpClientRequest.setHeaders({
              "user-agent": "padukan",
              "x-github-api-version": API_VERSION,
            })
          )
        )
        .pipe(Effect.mapError((failure) => unavailable(failure.message)));

    /** A REST GET. Empty `params` values are left out of the URL. */
    const rest = <T>(
      accessToken: Redacted.Redacted,
      path: string,
      params: Record<string, string>,
      body: Schema.ConstraintDecoder<T>
    ) =>
      Effect.gen(function* () {
        const response = yield* send(
          HttpClientRequest.get(`${API_ORIGIN}${path}`).pipe(
            HttpClientRequest.bearerToken(Redacted.value(accessToken)),
            HttpClientRequest.accept("application/vnd.github+json"),
            HttpClientRequest.setUrlParams(
              Object.entries(params).filter(([, value]) => value !== "")
            )
          )
        );

        if (response.status >= 400) {
          return yield* errorFromStatus(response, yield* DateTime.now);
        }

        return yield* HttpClientResponse.schemaBodyJson(body)(response).pipe(
          Effect.mapError(() => unreadable(response))
        );
      });

    /** Sends a GraphQL document. `partial` keeps data next to NOT_FOUND errors. */
    const graphql = <T>(
      accessToken: Redacted.Redacted,
      query: string,
      variables: Schema.JsonObject,
      data: Schema.ConstraintDecoder<T>,
      partial = false
    ) =>
      Effect.gen(function* () {
        const response = yield* send(
          HttpClientRequest.post(GRAPHQL_ENDPOINT).pipe(
            HttpClientRequest.bearerToken(Redacted.value(accessToken)),
            HttpClientRequest.acceptJson,
            HttpClientRequest.bodyJsonUnsafe({ query, variables })
          )
        );

        if (response.status >= 400) {
          return yield* errorFromStatus(response, yield* DateTime.now);
        }

        const body = yield* HttpClientResponse.schemaBodyJson(GraphQLBody)(
          response
        ).pipe(Effect.mapError(() => unreadable(response)));

        const errors = (body.errors ?? []).filter(
          (error) => !(partial && error.type === "NOT_FOUND")
        );

        if (errors.length > 0) {
          return yield* errorFromGraphQL(errors);
        }

        return yield* Schema.decodeUnknownEffect(data)(body.data).pipe(
          Effect.mapError(() => unreadable(response))
        );
      });

    const requestToken = (params: Record<string, string>) =>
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
          return yield* unavailable(`GitHub answered ${response.status}`);
        }

        const body = yield* HttpClientResponse.schemaBodyJson(TokenResponse)(
          response
        ).pipe(Effect.mapError(() => unreadable(response)));

        if (body.access_token === undefined) {
          // `bad_verification_code`, `bad_refresh_token`: the grant is gone.
          return yield* body.error?.startsWith("bad_") === true
            ? new ProviderAuthExpired()
            : unavailable(`GitHub refused the token request (${body.error})`);
        }

        return tokenSetOf(body.access_token, body, yield* DateTime.now);
      });

    const installations = (accessToken: Redacted.Redacted) =>
      Effect.map(
        rest(
          accessToken,
          "/user/installations",
          { per_page: "100" },
          Installations
        ),
        (body) =>
          body.installations.flatMap((installation) =>
            installation.account === null
              ? []
              : [{ id: installation.id, account: installation.account }]
          )
      );

    const mutatedIssue = <T>(
      connection: ProviderConnection,
      query: string,
      variables: Schema.JsonObject,
      data: Schema.ConstraintDecoder<T>,
      issueOf: (value: T) => IssueNode
    ) =>
      Effect.map(
        graphql(connection.accessToken, query, variables, data),
        (value) => fromNode(issueOf(value), connection)
      );

    /**
     * Removes every assignee. GitHub has no "clear" input, so this reads
     * them first.
     */
    const unassignAll = (
      connection: ProviderConnection,
      issueExternalId: string
    ) =>
      Effect.gen(function* () {
        const { node } = yield* graphql(
          connection.accessToken,
          ISSUE_QUERY,
          { id: issueExternalId },
          IssueData
        );

        if (node === null || !isIssueNode(node)) {
          return yield* new ProviderNotFound();
        }

        const assigneeIds = node.assignees.nodes.map(({ id }) => id);

        if (assigneeIds.length === 0) {
          return node;
        }

        const { removeAssigneesFromAssignable } = yield* graphql(
          connection.accessToken,
          UNASSIGN_MUTATION,
          { id: issueExternalId, assigneeIds },
          UnassignData
        );

        return removeAssigneesFromAssignable.assignable;
      });

    /** Issues assigned to the Identity, in this Connection's account. */
    const readAssigned = (
      connection: ProviderConnection,
      token: PageToken,
      stream: NonNullable<PageToken["assigned"]>
    ) =>
      Effect.map(
        rest(
          connection.accessToken,
          "/issues",
          {
            filter: "assigned",
            state: token.openOnly ? "open" : "all",
            sort: "updated",
            direction: "asc",
            per_page: String(PAGE_SIZE),
            page: String(stream.page),
            since: stream.since ?? "",
          },
          RestIssues
        ),
        (items): AssignedRead => ({
          stream,
          // The list spans every installation the User can reach.
          issues: items.flatMap((item) =>
            item.pull_request === undefined &&
            item.repository !== undefined &&
            item.repository.owner.node_id === connection.externalAccountId
              ? [fromRest(item, item.repository, connection)]
              : []
          ),
          more:
            items.length < PAGE_SIZE
              ? Option.none()
              : Option.fromUndefinedOr(items.at(-1)?.updated_at),
        })
      );

    /**
     * The Issues that mention the Identity, updated since the pull's
     * `since`, newest first (ADR 0014). `GET /notifications` refuses GitHub
     * App user tokens, so `GET /issues?filter=mentioned` stands in. It
     * reads mentions in descriptions and Comments alike.
     */
    const readMentioned = (
      connection: ProviderConnection,
      request: PullRequest
    ) =>
      Effect.map(
        rest(
          connection.accessToken,
          "/issues",
          {
            filter: "mentioned",
            state: Option.isNone(request.since) ? "open" : "all",
            sort: "updated",
            direction: "desc",
            per_page: String(MENTION_LIMIT),
            since: Option.getOrElse(Option.map(request.since, iso), () => ""),
          },
          RestIssues
        ),
        (items) =>
          items.flatMap((item) =>
            item.pull_request === undefined &&
            item.repository !== undefined &&
            item.repository.owner.node_id === connection.externalAccountId
              ? [fromRest(item, item.repository, connection)]
              : []
          )
      );

    /**
     * Every Followed Source still to read, the tracked Issues, and the
     * newest Comment of the `latest` Issues (assigned ones, read over REST),
     * at once.
     */
    const readNodes = (
      connection: ProviderConnection,
      token: PageToken,
      latest: readonly string[]
    ) =>
      Effect.gen(function* () {
        const variables = Object.fromEntries<Schema.Json>([
          ["states", token.openOnly ? ["OPEN"] : ["OPEN", "CLOSED"]],
          ...(latest.length > 0 ? [["latest", [...latest]] as const] : []),
          ...(token.tracked.length > 0
            ? [["tracked", [...token.tracked]] as const]
            : []),
          ...token.sources.flatMap((source, index) => [
            [`r${index}`, source.id] as const,
            [`s${index}`, source.since] as const,
            [`a${index}`, source.after] as const,
          ]),
        ]);

        const data = yield* graphql(
          connection.accessToken,
          pullQuery(
            token.sources.length,
            token.tracked.length > 0,
            latest.length > 0
          ),
          variables,
          PullData,
          true
        );

        const tracked = Option.match(decodeTracked(data.tracked), {
          onNone: () => [],
          onSome: (nodes) =>
            nodes.flatMap((node) =>
              isIssueNode(node) ? [fromNode(node, connection)] : []
            ),
        });

        const sources = token.sources.map((source, index): SourceRead => {
          const issues = decodeSourceNode(data[`r${index}`]).pipe(
            Option.flatMap((value) => Option.fromNullishOr(value?.issues))
          );

          // A repository that's gone or unreadable has nothing more to read.
          if (Option.isNone(issues)) {
            return { source, issues: [], more: Option.none(), endCursor: null };
          }

          const { nodes, pageInfo } = issues.value;

          return {
            source,
            issues: nodes.map((issue) => fromNode(issue, connection)),
            more: pageInfo.hasNextPage
              ? Option.fromUndefinedOr(nodes.at(-1)?.updatedAt)
              : Option.none(),
            endCursor: pageInfo.endCursor,
          };
        });

        const comments = new Map(
          Option.getOrElse(decodeLatest(data.latest), () => []).flatMap(
            (node) =>
              node !== null && "id" in node
                ? [
                    [
                      node.id,
                      latestOf(node.comments, connection.identityExternalId),
                    ] as const,
                  ]
                : []
          )
        );

        return { tracked, sources, comments };
      });

    /**
     * One page across three streams: Issues assigned to the Identity,
     * each Followed Source, and the tracked Issues. Streams page on their
     * own, so a page only returns Issues up to the earliest point a stream
     * stopped at, the watermark. That keeps the page oldest first across
     * streams, so the sync cursor can move to its last Issue. A stream that
     * read past the watermark starts again from it on the next page.
     */
    const pull = (
      connection: ProviderConnection,
      request: PullRequest
    ): Effect.Effect<PullPage, ProviderError> =>
      Effect.gen(function* () {
        const token = Option.match(request.page, {
          onNone: () => firstPage(request),
          onSome: (page) =>
            Option.getOrElse(decodePageToken(page), () => firstPage(request)),
        });

        const restAssigned =
          token.assigned === null
            ? Option.none<AssignedRead>()
            : Option.some(
                yield* readAssigned(connection, token, token.assigned)
              );

        // Mentions are read once per pull, on its first page.
        const restMentioned = Option.isNone(request.page)
          ? yield* readMentioned(connection, request)
          : [];

        const latest = [
          ...new Set([
            ...Option.match(restAssigned, {
              onNone: () => [],
              onSome: (read) => read.issues.map((issue) => issue.externalId),
            }),
            ...restMentioned.map((issue) => issue.externalId),
          ]),
        ];

        const nodes =
          token.sources.length > 0 ||
          token.tracked.length > 0 ||
          latest.length > 0
            ? yield* readNodes(connection, token, latest)
            : {
                tracked: [],
                sources: [],
                comments: new Map<string, Option.Option<LatestComment>>(),
              };

        const assigned = Option.map(restAssigned, (read) => ({
          ...read,
          issues: read.issues.map((issue) => ({
            ...issue,
            latestComment:
              nodes.comments.get(issue.externalId) ?? Option.none(),
          })),
        }));

        const mentioned = restMentioned.map((issue) => ({
          ...issue,
          latestComment: nodes.comments.get(issue.externalId) ?? Option.none(),
        }));

        const reads: readonly Read[] = [
          ...Option.toArray(assigned),
          ...nodes.sources,
        ];

        const watermark = Option.fromUndefinedOr(
          reads
            .flatMap((read) => Option.toArray(read.more))
            .toSorted(DateTime.Order)[0]
        );

        const within = (at: DateTime.Utc) =>
          Option.match(watermark, {
            onNone: () => true,
            onSome: (limit) => !DateTime.isGreaterThan(at, limit),
          });

        const byId = new Map<string, ProviderIssue>();

        for (const issue of [
          ...reads.flatMap((read) => read.issues),
          ...nodes.tracked,
        ]) {
          if (within(issue.updatedAt)) {
            byId.set(issue.externalId, issue);
          }
        }

        /** A stream that read past the watermark starts again from it. */
        const restartAt = (last: DateTime.Utc) =>
          Option.filter(watermark, (limit) =>
            DateTime.isGreaterThan(last, limit)
          );

        const nextAssigned = Option.flatMap(assigned, ({ stream, more }) =>
          Option.map(more, (last) =>
            Option.match(restartAt(last), {
              onSome: (limit) => ({ since: justBefore(limit), page: 1 }),
              // Move `since` up to the last Issue read. If every Issue on
              // the page shares one second, take the next page instead.
              onNone: () =>
                isAfter(
                  DateTime.subtractDuration(last, TIE_MARGIN),
                  stream.since
                )
                  ? { since: justBefore(last), page: 1 }
                  : { since: stream.since, page: stream.page + 1 },
            })
          )
        );

        const nextSources = nodes.sources.flatMap(
          ({ source, more, endCursor }) =>
            Option.match(more, {
              onNone: () => [],
              onSome: (last) => [
                Option.match(restartAt(last), {
                  onSome: (limit) => ({
                    id: source.id,
                    since: justBefore(limit),
                    after: null,
                  }),
                  onNone: () => ({ ...source, after: endCursor }),
                }),
              ],
            })
        );

        const nextTracked = nodes.tracked
          .filter((issue) => !within(issue.updatedAt))
          .map((issue) => issue.externalId);

        const next: PageToken = {
          openOnly: token.openOnly,
          assigned: Option.getOrNull(nextAssigned),
          sources: nextSources,
          tracked: nextTracked,
        };

        const done =
          next.assigned === null &&
          next.sources.length === 0 &&
          next.tracked.length === 0;

        return {
          issues: [...byId.values()].toSorted((a, b) =>
            DateTime.Order(a.updatedAt, b.updatedAt)
          ),
          mentioned,
          nextPage: done ? Option.none() : Option.some(encodePageToken(next)),
        };
      });

    const provider: Provider = {
      id: "github",
      capabilities: { comments: true, create: true, statusModel: "openClosed" },
      installUrl: Option.map(
        options.appSlug,
        (slug) => new URL(`https://github.com/apps/${slug}/installations/new`)
      ),

      authorizeUrl: ({ state, pkce }) =>
        Effect.sync(() => {
          const url = new URL(AUTHORIZE_ENDPOINT);
          url.search = new URLSearchParams({
            client_id: options.clientId,
            redirect_uri: options.redirectUri.toString(),
            state,
            code_challenge: pkce.challenge,
            code_challenge_method: "S256",
          }).toString();

          return url;
        }),

      exchangeCode: ({ code, pkce }) =>
        requestToken({
          code,
          code_verifier: Redacted.value(pkce.verifier),
          redirect_uri: options.redirectUri.toString(),
        }),

      refresh: ({ refreshToken }) =>
        requestToken({
          grant_type: "refresh_token",
          refresh_token: Redacted.value(refreshToken),
        }),

      // One grant reaches every account where the app is installed and the
      // User has access. Each account is a Connection.
      discover: ({ accessToken }) =>
        Effect.map(installations(accessToken), (found) =>
          found.map(({ account }) => ({
            externalAccountId: account.node_id,
            displayName:
              account.login ?? account.slug ?? account.name ?? "GitHub",
          }))
        ),

      identity: ({ accessToken }) =>
        Effect.map(
          graphql(accessToken, VIEWER_QUERY, {}, ViewerData),
          ({ viewer }) => ({
            externalId: viewer.id,
            name: viewer.name ?? viewer.login,
          })
        ),

      listSources: (connection) =>
        Effect.gen(function* () {
          const installation = (yield* installations(
            connection.accessToken
          )).find(
            ({ account }) => account.node_id === connection.externalAccountId
          );

          if (installation === undefined) {
            return yield* new ProviderNotFound();
          }

          const repositories = [];

          for (let page = 1; page <= MAX_REPOSITORY_PAGES; page += 1) {
            const body = yield* rest(
              connection.accessToken,
              `/user/installations/${installation.id}/repositories`,
              { per_page: String(REPOSITORY_PAGE_SIZE), page: String(page) },
              Repositories
            );

            repositories.push(...body.repositories);

            if (body.repositories.length < REPOSITORY_PAGE_SIZE) {
              break;
            }
          }

          return repositories.flatMap((repository) =>
            repository.has_issues === false
              ? []
              : [
                  {
                    externalId: repository.node_id,
                    kind: "repo" as const,
                    name: repository.name,
                    key: Option.none(),
                  },
                ]
          );
        }),

      pull,

      get: (connection, issueExternalId) =>
        Effect.flatMap(
          graphql(
            connection.accessToken,
            ISSUE_QUERY,
            { id: issueExternalId },
            IssueData
          ),
          ({ node }) =>
            node !== null && isIssueNode(node)
              ? Effect.succeed(fromNode(node, connection))
              : Effect.fail(new ProviderNotFound())
        ),

      statusOptions: () => Effect.succeed(STATUS_OPTIONS),

      detail: (connection, issueExternalId) =>
        Effect.flatMap(
          graphql(
            connection.accessToken,
            DETAIL_QUERY,
            { id: issueExternalId },
            DetailData
          ),
          ({ node }) =>
            node?.comments === undefined
              ? Effect.fail(new ProviderNotFound())
              : Effect.succeed({
                  description: Option.liftPredicate(
                    node.body ?? "",
                    (body) => body.trim() !== ""
                  ),
                  comments: node.comments.nodes
                    .map(toComment)
                    .toSorted((a, b) =>
                      DateTime.Order(a.createdAt, b.createdAt)
                    ),
                })
        ),

      setStatus: (connection, issueExternalId, statusExternalId) => {
        switch (statusExternalId) {
          case OPEN.externalId: {
            return mutatedIssue(
              connection,
              REOPEN_MUTATION,
              { id: issueExternalId },
              ReopenData,
              ({ reopenIssue }) => reopenIssue.issue
            );
          }

          case COMPLETED.externalId:
          case NOT_PLANNED.externalId: {
            return mutatedIssue(
              connection,
              CLOSE_MUTATION,
              {
                id: issueExternalId,
                reason: statusExternalId.toUpperCase(),
              },
              CloseData,
              ({ closeIssue }) => closeIssue.issue
            );
          }

          default: {
            return Effect.fail(
              unavailable(`GitHub has no Status "${statusExternalId}"`)
            );
          }
        }
      },

      setAssignee: (connection, issueExternalId, to) =>
        Effect.gen(function* () {
          const issue =
            to === "identity"
              ? yield* Effect.map(
                  graphql(
                    connection.accessToken,
                    ASSIGN_MUTATION,
                    {
                      id: issueExternalId,
                      assigneeIds: [connection.identityExternalId],
                    },
                    AssignData
                  ),
                  ({ addAssigneesToAssignable }) =>
                    addAssigneesToAssignable.assignable
                )
              : yield* unassignAll(connection, issueExternalId);

          const assignees = issue.assignees.nodes.map(({ id }) => id);

          // GitHub ignores an assignee change from a User who can't push to
          // the repository, without an error.
          const applied =
            to === "identity"
              ? assignees.includes(connection.identityExternalId)
              : assignees.length === 0;

          return applied
            ? fromNode(issue, connection)
            : yield* new ProviderForbidden();
        }),

      addComment: (connection, issueExternalId, body) =>
        Effect.map(
          graphql(
            connection.accessToken,
            ADD_COMMENT_MUTATION,
            { id: issueExternalId, body },
            AddCommentData
          ),
          ({ addComment }) => toComment(addComment.commentEdge.node)
        ),

      createIssue: (connection, sourceExternalId, input) =>
        mutatedIssue(
          connection,
          CREATE_ISSUE_MUTATION,
          {
            repositoryId: sourceExternalId,
            title: input.title,
            body: Option.getOrNull(input.description),
            // Assigned to the Identity, so it shows in My Issues. GitHub
            // drops the assignee if the User can't push to the repository.
            assigneeIds: [connection.identityExternalId],
          },
          CreateIssueData,
          ({ createIssue }) => createIssue.issue
        ),
    };

    return provider;
  });

/** The GitHub Provider as a service, so its Layer can be swapped for the fake. */
export class GitHubProvider extends Context.Service<GitHubProvider, Provider>()(
  "@padukan/providers/GitHubProvider"
) {}

export const layer = (options: GitHubOptions) =>
  Layer.effect(GitHubProvider, make(options));
