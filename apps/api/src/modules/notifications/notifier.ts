import type {
  NotificationReason,
  NotificationSettings,
  UserId,
} from "@padukan/domain";
import { NotificationsUnavailable } from "@padukan/domain";
import { Context, Effect, Layer, Option } from "effect";

import type { IssueChange } from "../issues/store.ts";
import * as Store from "./store.ts";
import type { PushMessage } from "./web-push.ts";
import * as WebPush from "./web-push.ts";

export interface NotifierShape {
  /**
   * Tells the User's Devices about the changes their settings ask for.
   * It never fails: a Notification that can't be sent is logged, and a
   * Device its push service forgot is removed.
   */
  readonly notify: (input: {
    readonly userId: UserId;
    readonly changes: readonly IssueChange[];
  }) => Effect.Effect<void>;
  /** Sends a test Notification to every Device and counts the ones sent. */
  readonly test: (input: {
    readonly userId: UserId;
  }) => Effect.Effect<number, NotificationsUnavailable>;
}

export class Notifier extends Context.Service<Notifier, NotifierShape>()(
  "@api/notifications/notifier"
) {}

/** Past this many Issues at once, one Notification sums them up. */
export const SEPARATE_LIMIT = 3;

/** What a Notification says the reason is. */
const reasonText: Record<NotificationReason, string> = {
  needsReply: "Needs your reply",
  assigned: "Assigned to you",
  snoozeEnded: "Back from snooze",
  changed: "Changed",
};

/** The reason a Notification names: the most specific one the User wants. */
export const reasonFor = (
  change: IssueChange,
  settings: NotificationSettings
): Option.Option<NotificationReason> =>
  Option.fromUndefinedOr(change.reasons.find((reason) => settings[reason]));

/** Where a tap goes: the Issue's Source, with its detail panel open. */
const issueUrl = (change: IssueChange) =>
  `/sources/${change.sourceId}?issue=${change.issueId}`;

/** One Notification per Issue, or one for them all past the limit. */
export const messagesFor = (
  picked: readonly { change: IssueChange; reason: NotificationReason }[]
): PushMessage[] => {
  if (picked.length <= SEPARATE_LIMIT) {
    return picked.map(({ change, reason }) => ({
      title: `${reasonText[reason]} · ${change.key}`,
      body: change.title,
      url: issueUrl(change),
      tag: change.issueId,
    }));
  }

  const keys = picked.map(({ change }) => change.key);
  const allReplies = picked.every(({ reason }) => reason === "needsReply");

  return [
    {
      title: allReplies
        ? `${picked.length} Issues need your reply`
        : `${picked.length} Issues need a look`,
      body: `${keys.slice(0, 6).join(", ")}${keys.length > 6 ? ", …" : ""}`,
      url: allReplies ? "/needs-reply" : "/",
      tag: "summary",
    },
  ];
};

export const make = Effect.gen(function* () {
  const store = yield* Store.Store;
  const push = yield* WebPush.WebPush;

  /** Sends each message to each Device; returns how many went out. */
  const sendAll = Effect.fnUntraced(function* (
    userId: UserId,
    messages: readonly PushMessage[]
  ) {
    const devices = yield* store.devices({ userId });

    const results = yield* Effect.forEach(
      devices.flatMap((device) =>
        messages.map((message) => ({ device, message }))
      ),
      ({ device, message }) =>
        push.send(device, message).pipe(
          Effect.tap((outcome) =>
            outcome === "gone"
              ? store.forgetDevice({ id: device.id })
              : Effect.void
          ),
          Effect.catchTag("PushFailed", (error) =>
            Effect.logWarning("notifications.send failed", {
              status: error.status,
            }).pipe(Effect.as("failed" as const))
          )
        ),
      { concurrency: 4 }
    );

    return results.filter((outcome) => outcome === "sent").length;
  });

  return Notifier.of({
    notify: Effect.fn("notifications.notify")(
      function* ({ userId, changes }) {
        if (changes.length === 0 || Option.isNone(push.publicKey)) {
          return;
        }

        const settings = yield* store.settings({ userId });

        const picked = changes.flatMap((change) =>
          Option.match(reasonFor(change, settings), {
            onNone: () => [],
            onSome: (reason) => [{ change, reason }],
          })
        );

        if (picked.length > 0) {
          yield* sendAll(userId, messagesFor(picked));
        }
      },
      Effect.catchCause((cause) =>
        Effect.logWarning("notifications.notify failed", cause)
      )
    ),
    test: Effect.fn("notifications.test")(function* ({ userId }) {
      if (Option.isNone(push.publicKey)) {
        return yield* new NotificationsUnavailable();
      }

      return yield* sendAll(userId, [
        {
          title: "Notifications are on",
          body: "Padukan will tell you here when an Issue needs you.",
          url: "/notifications",
          tag: "test",
        },
      ]);
    }),
  });
});

export const layer = Layer.effect(Notifier, make);
