import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { ListAccessTokens } from "./queries/list-access-tokens.ts";

export class RevokeAccessToken extends UiHttpApi.CommandService<RevokeAccessToken>()(
  "web/api/RevokeAccessToken",
  {
    api: Api,
    client: ApiClient,
    group: "accessTokens",
    endpoint: "revoke",
    invalidates: () => [ListAccessTokens],
  }
) {}
