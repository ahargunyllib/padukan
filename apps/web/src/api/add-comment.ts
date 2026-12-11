import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { IssueDetailQuery } from "./queries/issue-detail.ts";
import { ListIssues } from "./queries/list-issues.ts";

export class AddComment extends UiHttpApi.CommandService<AddComment>()(
  "web/api/AddComment",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "addComment",
    // Needs reply drops an Issue once the User's Comment is the newest.
    invalidates: ({ params }) => [
      IssueDetailQuery.entry({ params }),
      ListIssues,
    ],
  }
) {}
