import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "../api-client.ts";

/**
 * Issues in every Connection whose title or key matches, open ones first.
 * Reads D1 only.
 */
export class SearchIssues extends UiHttpApi.QueryService<SearchIssues>()(
  "web/api/SearchIssues",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "search",
    staleTime: "10 seconds",
  }
) {}
