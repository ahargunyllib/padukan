import { Api } from "@padukan/api";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { GetNotifications } from "./queries/get-notifications.ts";

/** Saves which reasons send a Notification. The switches move at once. */
export class SetNotificationSettings extends UiHttpApi.CommandService<SetNotificationSettings>()(
  "web/api/SetNotificationSettings",
  {
    api: Api,
    client: ApiClient,
    group: "notifications",
    endpoint: "setSettings",
    invalidates: () => [GetNotifications],
    optimistic: ({ payload }) => [
      GetNotifications.patchAll((state) => ({ ...state, settings: payload })),
    ],
  }
) {}

/** Tells the server this browser's push subscription. */
export class AddDevice extends UiHttpApi.CommandService<AddDevice>()(
  "web/api/AddDevice",
  {
    api: Api,
    client: ApiClient,
    group: "notifications",
    endpoint: "addDevice",
    invalidates: () => [GetNotifications],
  }
) {}

export class RemoveDevice extends UiHttpApi.CommandService<RemoveDevice>()(
  "web/api/RemoveDevice",
  {
    api: Api,
    client: ApiClient,
    group: "notifications",
    endpoint: "removeDevice",
    invalidates: () => [GetNotifications],
  }
) {}

/** Sends a test Notification to every Device. */
export class SendTestNotification extends UiHttpApi.CommandService<SendTestNotification>()(
  "web/api/SendTestNotification",
  {
    api: Api,
    client: ApiClient,
    group: "notifications",
    endpoint: "test",
  }
) {}
