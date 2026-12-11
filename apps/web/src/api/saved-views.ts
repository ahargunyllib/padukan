import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { ListSavedViews } from "./queries/list-saved-views.ts";

/** Saves the current View, its Filter and its search under a name. */
export class SaveView extends UiHttpApi.CommandService<SaveView>()(
  "web/api/SaveView",
  {
    api: Api,
    client: ApiClient,
    group: "savedViews",
    endpoint: "create",
    invalidates: () => [ListSavedViews],
  }
) {}

/** Deletes a Saved View. It leaves the sidebar at once. */
export class DeleteSavedView extends UiHttpApi.CommandService<DeleteSavedView>()(
  "web/api/DeleteSavedView",
  {
    api: Api,
    client: ApiClient,
    group: "savedViews",
    endpoint: "delete",
    invalidates: () => [ListSavedViews],
    optimistic: ({ params }) => [
      ListSavedViews.patchAll((views) =>
        views.filter((view) => view.id !== params.id)
      ),
    ],
  }
) {}
