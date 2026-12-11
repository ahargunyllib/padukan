import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "../api-client.ts";

/** The User's Saved Views, oldest first. */
export class ListSavedViews extends UiHttpApi.QueryService<ListSavedViews>()(
  "web/api/ListSavedViews",
  {
    api: Api,
    client: ApiClient,
    group: "savedViews",
    endpoint: "list",
    staleTime: "5 minutes",
  }
) {}
