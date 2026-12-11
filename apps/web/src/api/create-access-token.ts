import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { ListAccessTokens } from "./queries/list-access-tokens.ts";

export class CreateAccessToken extends UiHttpApi.CommandService<CreateAccessToken>()(
  "web/api/CreateAccessToken",
  {
    api: Api,
    client: ApiClient,
    group: "accessTokens",
    endpoint: "create",
    invalidates: () => [ListAccessTokens],
  }
) {}
