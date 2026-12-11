import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { GetDayPlan } from "./queries/get-day-plan.ts";
import { IssueDetailQuery } from "./queries/issue-detail.ts";
import { ListIssues } from "./queries/list-issues.ts";
import { StatusOptions } from "./queries/status-options.ts";

/**
 * Reads one Issue from its Provider now and stores it. Its row, its detail
 * panel and its Statuses read again, so the next sync needn't come first.
 */
export class RefreshIssue extends UiHttpApi.CommandService<RefreshIssue>()(
  "web/api/RefreshIssue",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "refresh",
    invalidates: ({ params }) => [
      ListIssues,
      GetDayPlan,
      IssueDetailQuery.entry({ params }),
      StatusOptions.entry({ params }),
    ],
  }
) {}
