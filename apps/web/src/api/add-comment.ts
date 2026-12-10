import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { IssueDetailQuery } from "./queries/issue-detail.ts";

export class AddComment extends UiHttpApi.CommandService<AddComment>()(
  "web/api/AddComment",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "addComment",
    invalidates: ({ params }) => [IssueDetailQuery.entry({ params })],
  }
) {}
