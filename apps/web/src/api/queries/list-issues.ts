import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "../api-client.ts";

/**
 * The open Issues of one View: My Issues, Unassigned, or one Source. Reads
 * D1 only.
 */
export class ListIssues extends UiHttpApi.QueryService<ListIssues>()(
  "web/api/ListIssues",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "list",
    staleTime: "10 seconds",
  }
) {}

/** The args of My Issues, which other pages count from too. */
export const myIssuesArgs = { query: { view: "mine" } } as const;
