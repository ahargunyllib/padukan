import { Api } from "@padukan/api";
import type { Issue } from "@padukan/domain";
import { Option } from "effect";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { GetDayPlan } from "./queries/get-day-plan.ts";
import { ListIssues } from "./queries/list-issues.ts";

/**
 * Assigns an Issue to the Identity, or to nobody. The row shows the new
 * assignee at once, in its View and in the Day Plan; if the Provider
 * refuses, the patch drops and the row reverts.
 */
export class SetAssignee extends UiHttpApi.CommandService<SetAssignee>()(
  "web/api/SetAssignee",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "setAssignee",
    invalidates: () => [ListIssues, GetDayPlan],
    optimistic: ({ params, payload }) => {
      const reassigned = (issue: Issue) =>
        issue.id === params.id
          ? { ...issue, assignee: payload.assignee }
          : issue;

      return [
        ListIssues.patchAll((issues) => issues.map(reassigned)),
        GetDayPlan.patchAll((plan) => ({
          ...plan,
          issues: plan.issues.map(reassigned),
          leftover: Option.map(plan.leftover, (leftover) => ({
            ...leftover,
            issues: leftover.issues.map(reassigned),
          })),
        })),
      ];
    },
  }
) {}
