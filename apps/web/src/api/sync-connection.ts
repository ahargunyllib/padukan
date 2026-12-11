import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { GetDayPlan } from "./queries/get-day-plan.ts";
import { ListConnections } from "./queries/list-connections.ts";
import { ListIssues } from "./queries/list-issues.ts";

/** Pulls one Connection from its Provider. The Worker skips it if it is fresh. */
export class SyncConnection extends UiHttpApi.CommandService<SyncConnection>()(
  "web/api/SyncConnection",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "sync",
    invalidates: () => [ListIssues, GetDayPlan],
  }
) {}

/**
 * The same pull, asked for by the User on a Connection's page. It also
 * reloads the Connections, so "Last synced" moves. The background poll
 * uses {@link SyncConnection}, which leaves them alone.
 */
export class SyncConnectionNow extends UiHttpApi.CommandService<SyncConnectionNow>()(
  "web/api/SyncConnectionNow",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "sync",
    invalidates: () => [ListIssues, GetDayPlan, ListConnections],
  }
) {}
