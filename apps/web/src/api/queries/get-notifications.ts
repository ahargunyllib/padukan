import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "../api-client.ts";

/** The server's VAPID key, the User's Notification settings and Devices. */
export class GetNotifications extends UiHttpApi.QueryService<GetNotifications>()(
  "web/api/GetNotifications",
  {
    api: Api,
    client: ApiClient,
    group: "notifications",
    endpoint: "get",
    staleTime: "30 seconds",
  }
) {}
