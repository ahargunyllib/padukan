import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { ListConnections } from "./queries/list-connections.ts";

export class RenameConnection extends UiHttpApi.CommandService<RenameConnection>()(
  "web/api/RenameConnection",
  {
    api: Api,
    client: ApiClient,
    group: "connections",
    endpoint: "rename",
    invalidates: () => [ListConnections],
  }
) {}
