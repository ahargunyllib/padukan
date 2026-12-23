import { RegExp, Schema } from "effect";

/**
 * Why Padukan notifies about an Issue (ADR 0019). Each one is a setting the
 * User turns on or off, for every Device at once.
 *
 * - `needsReply`: someone mentioned the Identity, or someone else commented
 *   on an Issue assigned to it or that mentions it.
 * - `assigned`: the Issue is newly assigned to the Identity.
 * - `snoozeEnded`: a Snooze ended, on its date or early because the Issue
 *   changed.
 * - `changed`: someone else changed the Status, assignee or Comments of an
 *   Issue assigned to the Identity: anything that makes it Unread.
 */
export const NotificationReason = Schema.Literals([
  "needsReply",
  "assigned",
  "snoozeEnded",
  "changed",
]);

export type NotificationReason = typeof NotificationReason.Type;

/** The reasons in the order a Notification names them, most specific first. */
export const NOTIFICATION_REASONS: readonly NotificationReason[] = [
  "needsReply",
  "assigned",
  "snoozeEnded",
  "changed",
];

/** Which reasons the User wants Notifications for. Padukan's own data. */
export const NotificationSettings = Schema.Struct({
  needsReply: Schema.Boolean,
  assigned: Schema.Boolean,
  snoozeEnded: Schema.Boolean,
  changed: Schema.Boolean,
});

export type NotificationSettings = typeof NotificationSettings.Type;

/** What a User gets before changing anything: all but every change. */
export const defaultNotificationSettings: NotificationSettings = {
  needsReply: true,
  assigned: true,
  snoozeEnded: true,
  changed: false,
};

/** The most Devices one User keeps. */
export const DEVICE_LIMIT = 10;

const Base64UrlString = Schema.NonEmptyString.pipe(
  Schema.check(
    Schema.isPattern(new RegExp.RegExp("^[A-Za-z0-9_-]+=*$")),
    Schema.isMaxLength(200)
  )
);

/** Where a push service takes a Device's Notifications: always HTTPS. */
export const PushEndpoint = Schema.NonEmptyString.pipe(
  Schema.check(
    Schema.isPattern(new RegExp.RegExp("^https://")),
    Schema.isMaxLength(1000)
  )
);

/**
 * A Device: one browser or installed app that shows the User's
 * Notifications. It is the browser's push subscription: the push service's
 * endpoint, and the keys that encrypt each message for it (RFC 8291).
 */
export const Device = Schema.Struct({
  endpoint: PushEndpoint,
  /** The Device's P-256 public key, base64url. */
  p256dh: Base64UrlString,
  /** The Device's 16-byte auth secret, base64url. */
  auth: Base64UrlString,
});

export type Device = typeof Device.Type;

/** The server has no VAPID keys, so it can't send Notifications. */
export class NotificationsUnavailable extends Schema.TaggedError<NotificationsUnavailable>()(
  "NotificationsUnavailable",
  {},
  { httpApiStatus: 503 }
) {}

/** The User already has the most Devices. */
export class DevicesFull extends Schema.TaggedError<DevicesFull>()(
  "DevicesFull",
  { limit: Schema.Int },
  { httpApiStatus: 409 }
) {
  override get message(): string {
    return `Notifications can go to at most ${this.limit} devices. Turn them off on one first.`;
  }
}
