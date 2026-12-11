import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { GetDayPlan } from "./queries/get-day-plan.ts";

/**
 * Saves a Day Plan's new order: an Issue added, taken out, moved or carried
 * over. The plan changes at once and reverts if the Worker refuses. Runs
 * queue, so quick moves reach the Worker in the order they were made.
 */
export class SetDayPlan extends UiHttpApi.CommandService<SetDayPlan>()(
  "web/api/SetDayPlan",
  {
    api: Api,
    client: ApiClient,
    group: "dayPlans",
    endpoint: "set",
    mode: "queue",
    invalidates: () => [GetDayPlan],
    optimistic: ({ params, payload }) => [
      GetDayPlan.patch({ params }, (plan) => ({
        ...plan,
        issueIds: payload.issueIds,
      })),
    ],
  }
) {}
