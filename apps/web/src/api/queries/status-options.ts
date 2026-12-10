import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "../api-client.ts";

/** The Statuses an Issue can move to, in the Provider's order. Asked live. */
export class StatusOptions extends UiHttpApi.QueryService<StatusOptions>()(
  "web/api/StatusOptions",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "statuses",
    staleTime: "5 minutes",
  }
) {}
