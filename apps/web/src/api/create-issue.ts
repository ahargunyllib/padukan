import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { ListMyIssues } from "./queries/list-my-issues.ts";

/** Creates an Issue in a Source, assigned to the Connection's Identity. */
export class CreateIssue extends UiHttpApi.CommandService<CreateIssue>()(
  "web/api/CreateIssue",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "create",
    invalidates: () => [ListMyIssues],
  }
) {}
