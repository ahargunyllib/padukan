import { Api } from "@padukan/api";
import { IssueId, Status } from "@padukan/domain";
import { Effect, Schema } from "effect";
import { Query, UiHttpApi } from "effect/ui";

import { ApiClient } from "../api-client.ts";

/** The Statuses an Issue can move to, in the Provider's order. Asked live. */
export class StatusOptions extends UiHttpApi.QueryService<StatusOptions>()(
  "web/api/StatusOptions",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "statuses",
    staleTime: "5 minutes",
  }
) {}

const IssueStatuses = Schema.Struct({
  issueId: IssueId,
  statuses: Schema.Array(Status),
});

/**
 * The Statuses of each of several Issues, for a Status change on a
 * selection. Each Issue is its own request, so each stays small enough for
 * the Worker's limits, and shares the cache with the one-Issue menu.
 */
export class StatusOptionsOfMany extends Query.Service<StatusOptionsOfMany>()(
  "web/api/StatusOptionsOfMany",
  {
    args: { ids: Schema.Array(IssueId) },
    success: Schema.Array(IssueStatuses),
    error: Schema.Literal("unavailable"),
    staleTime: "5 minutes",
  }
) {
  static readonly layer = this.toLayer(({ ids }) =>
    Effect.forEach(
      ids,
      (id) =>
        StatusOptions.get({ params: { id } }).pipe(
          Effect.map((statuses) => ({ issueId: id, statuses }))
        ),
      { concurrency: "unbounded" }
    ).pipe(Effect.mapError(() => "unavailable" as const))
  );
}
