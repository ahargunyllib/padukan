import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "../api-client.ts";

/** The signed-in User and their Session. Fails with `Unauthorized` when signed out. */
export class GetSession extends UiHttpApi.QueryService<GetSession>()(
  "web/api/GetSession",
  {
    api: Api,
    client: ApiClient,
    group: "auth",
    endpoint: "getSession",
    staleTime: "5 minutes",
  }
) {}
