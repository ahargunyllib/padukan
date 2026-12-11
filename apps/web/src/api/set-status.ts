import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { ListIssues } from "./queries/list-issues.ts";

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
    invalidates: () => [ListIssues],
    optimistic: ({ params, payload }) => [
      ListIssues.patchAll((issues) =>
        issues.map((issue) =>
          issue.id === params.id ? { ...issue, status: payload.status } : issue
        )
      ),
    ],
  }
) {}
