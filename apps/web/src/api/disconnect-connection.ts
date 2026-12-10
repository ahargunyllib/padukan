import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { ListConnections } from "./queries/list-connections.ts";

export class DisconnectConnection extends UiHttpApi.CommandService<DisconnectConnection>()(
  "web/api/DisconnectConnection",
  {
    api: Api,
    client: ApiClient,
    group: "connections",
    endpoint: "disconnect",
    invalidates: () => [ListConnections],
  }
) {}
