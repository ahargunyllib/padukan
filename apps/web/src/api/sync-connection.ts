import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { ListMyIssues } from "./queries/list-my-issues.ts";

/** Pulls one Connection from its Provider. The Worker skips it if it is fresh. */
export class SyncConnection extends UiHttpApi.CommandService<SyncConnection>()(
  "web/api/SyncConnection",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "sync",
    invalidates: () => [ListMyIssues],
  }
) {}
