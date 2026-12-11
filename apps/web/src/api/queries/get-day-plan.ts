import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "../api-client.ts";

/**
 * One date's Day Plan, with what is left over from the last one. Every
 * Issues View reads today's, to mark planned Issues and to toggle them.
 */
export class GetDayPlan extends UiHttpApi.QueryService<GetDayPlan>()(
  "web/api/GetDayPlan",
  {
    api: Api,
    client: ApiClient,
    group: "dayPlans",
    endpoint: "get",
    staleTime: "10 seconds",
  }
) {}
