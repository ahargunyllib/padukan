import { Api } from "@padukan/api";
import type { Issue } from "@padukan/domain";
import { Option } from "effect";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { GetDayPlan } from "./queries/get-day-plan.ts";
import { ListIssues } from "./queries/list-issues.ts";

/**
 * Marks Issues read or unread: `u`, or opening an Issue's details. The rows
 * change at once, in every View and the Day Plan; if the Worker refuses,
 * the patch drops and they revert. Nothing reaches the Provider.
 */
export class MarkRead extends UiHttpApi.CommandService<MarkRead>()(
  "web/api/MarkRead",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "markRead",
    invalidates: () => [ListIssues, GetDayPlan],
    optimistic: ({ payload }) => {
      const ids = new Set<string>(payload.issueIds);

      const marked = (issue: Issue) =>
        ids.has(issue.id) ? { ...issue, unread: payload.unread } : issue;

      return [
        ListIssues.patchAll((issues) => issues.map(marked)),
        GetDayPlan.patchAll((plan) => ({
          ...plan,
          issues: plan.issues.map(marked),
          leftover: Option.map(plan.leftover, (leftover) => ({
            ...leftover,
            issues: leftover.issues.map(marked),
          })),
        })),
      ];
    },
  }
) {}
