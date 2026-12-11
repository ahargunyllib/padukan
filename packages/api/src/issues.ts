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
  ReadIssueIds,
  Source,
  SourceId,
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
 * Which built-in View to list: My Issues, Unassigned, or one Source (with
 * `source`). Each lists open Issues only.
 */
export const IssueView = Schema.Literals(["mine", "unassigned", "source"]);

export type IssueView = typeof IssueView.Type;

export const ListIssuesQuery = Schema.Struct({
  view: IssueView,
  source: SourceId.pipe(Schema.optionalKey),
});

export type ListIssuesQuery = typeof ListIssuesQuery.Type;

/**
 * Marks Issues read or unread: `u` on the focused Issue or the Selection,
 * or opening its details. Padukan's own data, never sent to a Provider.
 */
export const MarkReadPayload = Schema.Struct({
  issueIds: ReadIssueIds,
  unread: Schema.Boolean,
});

export type MarkReadPayload = typeof MarkReadPayload.Type;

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
