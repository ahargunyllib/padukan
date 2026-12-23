import {
  Device,
  DevicesFull,
  NotificationSettings,
  NotificationsUnavailable,
  PushEndpoint,
} from "@padukan/domain";
import { Schema } from "effect";
import * as HttpApiEndpoint from "effect/http-api/HttpApiEndpoint";
import * as HttpApiGroup from "effect/http-api/HttpApiGroup";
import * as HttpApiSchema from "effect/http-api/HttpApiSchema";

import { RequireAuth } from "./auth";

/** What the Notifications page needs to know (ADR 0019). */
export const NotificationsState = Schema.Struct({
  /**
   * The server's VAPID public key, base64url, which a browser subscribes
   * with. None when the server has no keys and can't send Notifications.
   */
  publicKey: Schema.OptionFromNullOr(Schema.String),
  settings: NotificationSettings,
  /** How many Devices show the User's Notifications. */
  devices: Schema.Int,
});

export type NotificationsState = typeof NotificationsState.Type;

/** The User's Notification settings and Devices (ADR 0019). */
export class NotificationsApiGroup extends HttpApiGroup.make("notifications")
  .add(
    HttpApiEndpoint.get("get", "/api/notifications", {
      success: NotificationsState,
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.put("setSettings", "/api/notifications/settings", {
      payload: NotificationSettings,
      success: NotificationSettings,
    }).middleware(RequireAuth)
  )
  .add(
    // Adding a Device that is already the User's refreshes its keys.
    HttpApiEndpoint.post("addDevice", "/api/notifications/devices", {
      payload: Device,
      success: HttpApiSchema.NoContent,
      error: [NotificationsUnavailable, DevicesFull],
    }).middleware(RequireAuth)
  )
  .add(
    // An endpoint that isn't the User's changes nothing.
    HttpApiEndpoint.post("removeDevice", "/api/notifications/devices/remove", {
      payload: Schema.Struct({ endpoint: PushEndpoint }),
      success: HttpApiSchema.NoContent,
    }).middleware(RequireAuth)
  )
  .add(
    // Sends a test Notification to every Device. `sent` counts the ones
    // the push service took.
    HttpApiEndpoint.post("test", "/api/notifications/test", {
      success: Schema.Struct({ sent: Schema.Int }),
      error: NotificationsUnavailable,
    }).middleware(RequireAuth)
  ) {}
