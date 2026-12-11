import { Api } from "@padukan/api";
import type { Issue } from "@padukan/domain";
import { Option } from "effect";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { GetDayPlan } from "./queries/get-day-plan.ts";
import { ListIssues } from "./queries/list-issues.ts";

/**
 * Moves an Issue to another Status. The row shows the new Status at once,
 * in its View and in the Day Plan; if the Provider refuses, the patch drops
 * and the row reverts.
 */
export class SetStatus extends UiHttpApi.CommandService<SetStatus>()(
  "web/api/SetStatus",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "setStatus",
    invalidates: () => [ListIssues, GetDayPlan],
    optimistic: ({ params, payload }) => {
      const moved = (issue: Issue) =>
        issue.id === params.id ? { ...issue, status: payload.status } : issue;

      return [
        ListIssues.patchAll((issues) => issues.map(moved)),
        GetDayPlan.patchAll((plan) => ({
          ...plan,
          issues: plan.issues.map(moved),
          leftover: Option.map(plan.leftover, (leftover) => ({
            ...leftover,
            issues: leftover.issues.map(moved),
          })),
        })),
      ];
    },
  }
) {}
