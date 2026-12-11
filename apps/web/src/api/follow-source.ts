import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { GetDayPlan } from "./queries/get-day-plan.ts";
import { ListIssues } from "./queries/list-issues.ts";
import { ListSources } from "./queries/list-sources.ts";

/**
 * Follows or unfollows a Source. The switch flips at once and reverts if
 * the Worker refuses. A newly Followed Source fills in on its Connection's
 * next sync.
 */
export class FollowSource extends UiHttpApi.CommandService<FollowSource>()(
  "web/api/FollowSource",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "followSource",
    invalidates: () => [ListSources, ListIssues, GetDayPlan],
    optimistic: ({ params, payload }) => [
      ListSources.patch({}, (sources) =>
        sources.map((source) =>
          source.id === params.id
            ? { ...source, followed: payload.followed }
            : source
        )
      ),
    ],
  }
) {}
