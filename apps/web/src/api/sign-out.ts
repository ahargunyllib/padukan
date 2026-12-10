import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { GetSession } from "./queries/get-session.ts";

/** Ends the Session. The session query then fails, which shows the sign-in page. */
export class SignOut extends UiHttpApi.CommandService<SignOut>()(
  "web/api/SignOut",
  {
    api: Api,
    client: ApiClient,
    group: "auth",
    endpoint: "signOut",
    invalidates: () => [GetSession],
  }
) {}
