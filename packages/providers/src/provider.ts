import type {
  AssignTo,
  ProviderError,
  ProviderId,
  StatusCategory,
} from "@padukan/domain";
import type { DateTime, Option, Redacted } from "effect";
import { Context, Effect, Layer, Schema } from "effect";

/** The tokens one Credential holds. */
export interface TokenSet {
  readonly accessToken: Redacted.Redacted;
  readonly refreshToken: Option.Option<Redacted.Redacted>;
  readonly expiresAt: Option.Option<DateTime.Utc>;
}

export interface Pkce {
  readonly verifier: Redacted.Redacted;
  readonly challenge: string;
}

/** One account the grant covers, before it becomes a Connection. */
export interface ConnectionDraft {
  readonly externalAccountId: string;
  readonly displayName: string;
}

export interface ProviderIdentity {
  readonly externalId: string;
  readonly name: string;
}

/** What a call needs to act inside one Connection. */
export interface ProviderConnection {
  readonly accessToken: Redacted.Redacted;
  readonly externalAccountId: string;
  readonly identityExternalId: string;
}

/** What a Source is called in its Provider. Stored, never shown. */
export type SourceKind = "team" | "project" | "repo" | "board" | "list";

export interface ProviderSource {
  readonly externalId: string;
  readonly kind: SourceKind;
  readonly name: string;
  readonly key: Option.Option<string>;
}

export interface ProviderStatus {
  readonly externalId: string;
  readonly name: string;
  readonly category: StatusCategory;
  readonly position: number;
}

/** An Issue's newest Comment: when it was written, and whether by the Identity. */
export interface LatestComment {
  readonly createdAt: DateTime.Utc;
  readonly byIdentity: boolean;
}

/** An Issue's sub-issues: how many are closed, of how many. */
export interface SubIssueProgress {
  readonly closed: number;
  readonly total: number;
}

/**
 * What blocks an Issue and how far its sub-issues are, read-only
 * (ADR 0018).
 */
export interface IssueRelations {
  /** How many open Issues block it. */
  readonly blockedBy: number;
  /** None when it has no sub-issues. */
  readonly subIssues: Option.Option<SubIssueProgress>;
}

export interface ProviderIssue {
  readonly externalId: string;
  readonly sourceExternalId: string;
  readonly key: string;
  readonly title: string;
  /** Its page in the Provider. Native Issues live only in Padukan. */
  readonly url: Option.Option<string>;
  readonly status: ProviderStatus;
  readonly assigneeExternalId: Option.Option<string>;
  readonly priority: Option.Option<number>;
  readonly dueOn: Option.Option<string>;
  readonly updatedAt: DateTime.Utc;
  /** Archived or deleted in the Provider. */
  readonly gone: boolean;
  /**
   * Its newest Comment. None when it has none, or when the Provider didn't
   * read it; Padukan then keeps the newest one it has seen.
   */
  readonly latestComment: Option.Option<LatestComment>;
  /**
   * What blocks it and its sub-issues. None when the Provider didn't read
   * them; Padukan then keeps what it has.
   */
  readonly relations: Option.Option<IssueRelations>;
}

/**
 * One page of an incremental pull, updated after `since`: Issues assigned to
 * the Identity, every Issue in the `followed` Sources, and the `tracked`
 * ones (so an Issue that was reassigned or moved comes back once and leaves
 * scope). Pages are oldest first, so `since` can advance to the last Issue
 * of any page. Without `since`, the pull skips finished Issues.
 */
export interface PullRequest {
  readonly since: Option.Option<DateTime.Utc>;
  /** External ids of the Followed Sources. */
  readonly followed: readonly string[];
  /** External ids of Issues Padukan holds as open and in scope. */
  readonly tracked: readonly string[];
  readonly page: Option.Option<string>;
}

export interface PullPage {
  readonly issues: readonly ProviderIssue[];
  /**
   * Issues that mention the Identity, from a Comment or the description,
   * since `since` (ADR 0014). Read on a pull's first page only, at most
   * {@link MENTION_LIMIT}, newest first. They come into scope and don't
   * move the sync cursor.
   */
  readonly mentioned: readonly ProviderIssue[];
  readonly nextPage: Option.Option<string>;
}

/** The most mentions one pull reads. Older ones in a busy poll are missed. */
export const MENTION_LIMIT = 50;

export interface ProviderComment {
  readonly externalId: string;
  readonly body: string;
  readonly authorName: string;
  readonly createdAt: DateTime.Utc;
}

export interface ProviderIssueDetail {
  readonly description: Option.Option<string>;
  readonly comments: readonly ProviderComment[];
}

export interface CreateIssueInput {
  readonly title: string;
  readonly description: Option.Option<string>;
}

export interface Capabilities {
  readonly comments: boolean;
  readonly create: boolean;
  readonly statusModel: "workflow" | "transitions" | "openClosed" | "lists";
}

/**
 * The one interface every Provider implements, Native included. Views and
 * Actions only ever call this. A Provider-specific case outside an
 * implementation is a design bug.
 */
export interface Provider {
  readonly id: ProviderId;
  readonly capabilities: Capabilities;
  /**
   * Where the User installs the Provider's app on an account, for Providers
   * where installing is a step apart from signing in (GitHub). Connecting
   * sends the User here when the grant reaches no account yet.
   */
  readonly installUrl: Option.Option<URL>;

  readonly authorizeUrl: (input: {
    readonly state: string;
    readonly pkce: Pkce;
  }) => Effect.Effect<URL>;
  readonly exchangeCode: (input: {
    readonly code: string;
    readonly pkce: Pkce;
  }) => Effect.Effect<TokenSet, ProviderError>;
  readonly refresh: (input: {
    readonly refreshToken: Redacted.Redacted;
  }) => Effect.Effect<TokenSet, ProviderError>;
  readonly discover: (input: {
    readonly accessToken: Redacted.Redacted;
  }) => Effect.Effect<readonly ConnectionDraft[], ProviderError>;
  readonly identity: (input: {
    readonly accessToken: Redacted.Redacted;
  }) => Effect.Effect<ProviderIdentity, ProviderError>;

  readonly listSources: (
    connection: ProviderConnection
  ) => Effect.Effect<readonly ProviderSource[], ProviderError>;
  readonly pull: (
    connection: ProviderConnection,
    request: PullRequest
  ) => Effect.Effect<PullPage, ProviderError>;
  /**
   * Reads one Issue as the Provider has it now, so it can be refreshed
   * without a pull. Fails with `ProviderNotFound` when it is deleted or
   * the Identity can't see it.
   */
  readonly get: (
    connection: ProviderConnection,
    issueExternalId: string
  ) => Effect.Effect<ProviderIssue, ProviderError>;
  readonly statusOptions: (
    connection: ProviderConnection,
    issueExternalId: string
  ) => Effect.Effect<readonly ProviderStatus[], ProviderError>;
  readonly detail: (
    connection: ProviderConnection,
    issueExternalId: string
  ) => Effect.Effect<ProviderIssueDetail, ProviderError>;

  readonly setStatus: (
    connection: ProviderConnection,
    issueExternalId: string,
    statusExternalId: string
  ) => Effect.Effect<ProviderIssue, ProviderError>;
  /**
   * Assigns the Issue to the Identity, or to nobody. Where an Issue can have
   * several assignees (GitHub), assigning keeps the others and unassigning
   * removes them all. Fails with `ProviderForbidden` when the Provider
   * doesn't let the Identity be assigned.
   */
  readonly setAssignee: (
    connection: ProviderConnection,
    issueExternalId: string,
    to: AssignTo
  ) => Effect.Effect<ProviderIssue, ProviderError>;
  readonly addComment: (
    connection: ProviderConnection,
    issueExternalId: string,
    body: string
  ) => Effect.Effect<ProviderComment, ProviderError>;
  readonly createIssue: (
    connection: ProviderConnection,
    sourceExternalId: string,
    input: CreateIssueInput
  ) => Effect.Effect<ProviderIssue, ProviderError>;
}

export class UnknownProvider extends Schema.TaggedError<UnknownProvider>()(
  "UnknownProvider",
  { provider: Schema.String }
) {}

/** Finds the Provider for a Connection. */
export class ProviderRegistry extends Context.Service<
  ProviderRegistry,
  {
    readonly get: (id: ProviderId) => Effect.Effect<Provider, UnknownProvider>;
  }
>()("@padukan/providers/ProviderRegistry") {}

export const layerRegistry = (providers: readonly Provider[]) =>
  Layer.succeed(ProviderRegistry, {
    get: (id) => {
      const found = providers.find((provider) => provider.id === id);

      return found === undefined
        ? Effect.fail(new UnknownProvider({ provider: id }))
        : Effect.succeed(found);
    },
  });
