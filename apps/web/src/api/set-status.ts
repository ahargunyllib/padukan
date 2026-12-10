import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { ListMyIssues } from "./queries/list-my-issues.ts";

/**
 * Moves an Issue to another Status. The row shows the new Status at once;
 * if the Provider refuses, the patch drops and the row reverts.
 */
export class SetStatus extends UiHttpApi.CommandService<SetStatus>()(
  "web/api/SetStatus",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "setStatus",
    invalidates: () => [ListMyIssues],
    optimistic: ({ params, payload }) => [
      ListMyIssues.patch({}, (issues) =>
        issues.map((issue) =>
          issue.id === params.id ? { ...issue, status: payload.status } : issue
        )
      ),
    ],
  }
) {}
