import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "../api-client.ts";

/** An Issue's description and Comments, read live from its Provider. */
export class IssueDetailQuery extends UiHttpApi.QueryService<IssueDetailQuery>()(
  "web/api/IssueDetail",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "detail",
    staleTime: "30 seconds",
  }
) {}
