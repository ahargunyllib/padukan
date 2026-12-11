import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "../api-client.ts";

/** The User's Access Tokens, newest first. */
export class ListAccessTokens extends UiHttpApi.QueryService<ListAccessTokens>()(
  "web/api/ListAccessTokens",
  {
    api: Api,
    client: ApiClient,
    group: "accessTokens",
    endpoint: "list",
    staleTime: "30 seconds",
  }
) {}
