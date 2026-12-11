import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { GetDayPlan } from "./queries/get-day-plan.ts";

/**
 * Adds Issues to the end of a date's Day Plan, such as tomorrow's when the
 * day is wrapped up. An Issue already in it stays where it is.
 */
export class AddToDayPlan extends UiHttpApi.CommandService<AddToDayPlan>()(
  "web/api/AddToDayPlan",
  {
    api: Api,
    client: ApiClient,
    group: "dayPlans",
    endpoint: "add",
    invalidates: () => [GetDayPlan],
  }
) {}
