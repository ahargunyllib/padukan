import {
  AssignTo,
  Comment,
  CommentBody,
  ConnectionId,
  ConnectionNotFound,
  Issue,
  IssueDetail,
  IssueId,
  IssueNotFound,
  IssueTitle,
  ProviderAuthExpired,
  ProviderForbidden,
  ProviderNotFound,
  ProviderRateLimited,
  ProviderUnavailable,
  IssueIdBatch,
  Source,
  SourceId,
  Snooze,
  SourceNotFound,
  Status,
} from "@padukan/domain";
import { Schema } from "effect";
import * as HttpApiEndpoint from "effect/http-api/HttpApiEndpoint";
import * as HttpApiGroup from "effect/http-api/HttpApiGroup";
import * as HttpApiSchema from "effect/http-api/HttpApiSchema";

import { RequireAuth } from "./auth";

/** What one sync request did. `more` means pages are left for the next poll. */
export const SyncResult = Schema.Struct({
  outcome: Schema.Literals(["synced", "skipped"]),
  changed: Schema.Int,
  more: Schema.Boolean,
});

export type SyncResult = typeof SyncResult.Type;

export const ProviderErrors = [
  ProviderAuthExpired,
  ProviderRateLimited,
  ProviderForbidden,
  ProviderNotFound,
  ProviderUnavailable,
] as const;

/** Errors of an Action on one Issue. */
const IssueErrors = [IssueNotFound, ConnectionNotFound, ...ProviderErrors];

export const CreateIssuePayload = Schema.Struct({
  sourceId: SourceId,
  title: IssueTitle,
  description: Schema.OptionFromNullOr(Schema.String),
});

export type CreateIssuePayload = typeof CreateIssuePayload.Type;

/**
 * Which built-in View to list: My Issues, Unassigned, one Source (with
 * `source`), Snoozed, or Needs reply. Each lists open Issues, and only
 * Snoozed lists snoozed ones.
 */
export const IssueView = Schema.Literals([
  "mine",
  "unassigned",
  "source",
  "snoozed",
  "needsReply",
]);

export type IssueView = typeof IssueView.Type;

/**
 * `closed=true` adds the View's Done and Canceled Issues after the open
 * ones, the most recently updated first, which a Status Category filter on
 * Done or Canceled asks for.
 */
export const ListIssuesQuery = Schema.Struct({
  view: IssueView,
  source: SourceId.pipe(Schema.optionalKey),
  closed: Schema.Literal("true").pipe(Schema.optionalKey),
});

export type ListIssuesQuery = typeof ListIssuesQuery.Type;

/**
 * Marks Issues read or unread: `u` on the focused Issue or the Selection,
 * or opening its details. Padukan's own data, never sent to a Provider.
 */
export const MarkReadPayload = Schema.Struct({
  issueIds: IssueIdBatch,
  unread: Schema.Boolean,
});

export type MarkReadPayload = typeof MarkReadPayload.Type;

/**
 * Snoozes Issues (ADR 0013), or with no `snooze` brings them back. Padukan's
 * own data, never sent to a Provider.
 */
export const SnoozePayload = Schema.Struct({
  issueIds: IssueIdBatch,
  snooze: Schema.OptionFromNullOr(Snooze),
});

export type SnoozePayload = typeof SnoozePayload.Type;

/** What the command palette types to find Issues: words of a title or a key. */
export const SearchIssuesQuery = Schema.Struct({
  q: Schema.Trimmed.pipe(
    Schema.check(Schema.isNonEmpty(), Schema.isMaxLength(200))
  ),
});

export type SearchIssuesQuery = typeof SearchIssuesQuery.Type;

export class IssuesApiGroup extends HttpApiGroup.make("issues")
  .add(
    HttpApiEndpoint.get("list", "/api/issues", {
      query: ListIssuesQuery,
      success: Schema.Array(Issue),
      error: SourceNotFound,
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.get("search", "/api/issues/search", {
      query: SearchIssuesQuery,
      success: Schema.Array(Issue),
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.post("markRead", "/api/issues/read", {
      payload: MarkReadPayload,
      success: HttpApiSchema.NoContent,
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.put("snooze", "/api/issues/snooze", {
      payload: SnoozePayload,
      success: HttpApiSchema.NoContent,
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.post("sync", "/api/connections/:id/sync", {
      params: { id: ConnectionId },
      success: SyncResult,
      error: [ConnectionNotFound, ...ProviderErrors],
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.get("sources", "/api/sources", {
      success: Schema.Array(Source),
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.patch("followSource", "/api/sources/:id", {
      params: { id: SourceId },
      payload: Schema.Struct({ followed: Schema.Boolean }),
      success: Source,
      error: SourceNotFound,
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.get("statuses", "/api/issues/:id/statuses", {
      params: { id: IssueId },
      success: Schema.Array(Status),
      error: IssueErrors,
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.get("detail", "/api/issues/:id/detail", {
      params: { id: IssueId },
      success: IssueDetail,
      error: IssueErrors,
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.post("refresh", "/api/issues/:id/refresh", {
      params: { id: IssueId },
      success: Issue,
      error: IssueErrors,
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.post("setStatus", "/api/issues/:id/status", {
      params: { id: IssueId },
      payload: Schema.Struct({ status: Status }),
      success: Issue,
      error: IssueErrors,
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.post("setAssignee", "/api/issues/:id/assignee", {
      params: { id: IssueId },
      payload: Schema.Struct({ assignee: AssignTo }),
      success: Issue,
      error: IssueErrors,
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.post("addComment", "/api/issues/:id/comments", {
      params: { id: IssueId },
      payload: Schema.Struct({ body: CommentBody }),
      success: Comment,
      error: IssueErrors,
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.post("create", "/api/issues", {
      payload: CreateIssuePayload,
      success: Issue,
      error: [
        SourceNotFound,
        IssueNotFound,
        ConnectionNotFound,
        ...ProviderErrors,
      ],
    }).middleware(RequireAuth)
  ) {}
