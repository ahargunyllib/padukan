import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "../api-client.ts";

/** Every Source of the User's Connections, for choosing where to create an Issue. */
export class ListSources extends UiHttpApi.QueryService<ListSources>()(
  "web/api/ListSources",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "sources",
    staleTime: "1 minute",
  }
) {}
