import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "../api-client.ts";

/** The User's Connections, oldest first. */
export class ListConnections extends UiHttpApi.QueryService<ListConnections>()(
  "web/api/ListConnections",
  {
    api: Api,
    client: ApiClient,
    group: "connections",
    endpoint: "list",
    staleTime: "30 seconds",
  }
) {}
