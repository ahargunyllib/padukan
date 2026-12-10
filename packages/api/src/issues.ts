import {
  ConnectionId,
  ConnectionNotFound,
  Issue,
  ProviderAuthExpired,
  ProviderForbidden,
  ProviderNotFound,
  ProviderRateLimited,
  ProviderUnavailable,
} from "@padukan/domain";
import { Schema } from "effect";
import * as HttpApiEndpoint from "effect/http-api/HttpApiEndpoint";
import * as HttpApiGroup from "effect/http-api/HttpApiGroup";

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

export class IssuesApiGroup extends HttpApiGroup.make("issues")
  .add(
    HttpApiEndpoint.get("mine", "/api/issues/mine", {
      success: Schema.Array(Issue),
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.post("sync", "/api/connections/:id/sync", {
      params: { id: ConnectionId },
      success: SyncResult,
      error: [ConnectionNotFound, ...ProviderErrors],
    }).middleware(RequireAuth)
  ) {}
