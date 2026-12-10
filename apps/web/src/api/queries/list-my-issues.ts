import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "../api-client.ts";

/** Open Issues assigned to the User's Identity in every Connection. Reads D1 only. */
export class ListMyIssues extends UiHttpApi.QueryService<ListMyIssues>()(
  "web/api/ListMyIssues",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "mine",
    staleTime: "10 seconds",
  }
) {}
