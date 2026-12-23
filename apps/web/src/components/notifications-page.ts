import type { NotificationsState } from "@padukan/api";
import type { NotificationSettings } from "@padukan/domain";
import {
  Device,
  NOTIFICATION_REASONS,
  NotificationReason,
} from "@padukan/domain";
import { Option, Predicate, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import {
  AddDevice,
  RemoveDevice,
  SendTestNotification,
  SetNotificationSettings,
} from "#api/notifications";
import { GetNotifications } from "#api/queries/get-notifications";
import type { PushState as PushStateType } from "#domain/push";
import {
  PushState,
  ReadPush,
  SubscribePush,
  UnsubscribePush,
} from "#domain/push";

export const NotificationsPageMessage = UiSchema.TaggedEnum({
  ReadDevice: { state: PushState },
  ClickedTurnOn: {},
  Subscribed: { device: Device },
  PushDenied: {},
  PushFailed: {},
  AddedDevice: { device: Device },
  FailedAddDevice: { full: Schema.Boolean },
  RefreshedDevice: {},
  ClickedTurnOff: {},
  Unsubscribed: { endpoint: Schema.NullOr(Schema.String) },
  RemovedDevice: {},
  ClickedTest: {},
  Tested: { sent: Schema.Int },
  FailedTest: {},
  ClickedSetting: { reason: NotificationReason },
  SavedSetting: {},
  FailedSetting: {},
});

const Message = NotificationsPageMessage;

/** What each reason's switch says. */
const reasons: Record<
  NotificationReason,
  { readonly label: string; readonly hint: string }
> = {
  needsReply: {
    label: "Needs reply",
    hint: "Someone mentions you, or someone else comments on your Issue.",
  },
  assigned: {
    label: "Assigned to you",
    hint: "An Issue is newly assigned to you.",
  },
  snoozeEnded: {
    label: "Snooze ends",
    hint: "A snoozed Issue comes back, on its date or because it changed.",
  },
  changed: {
    label: "Every change",
    hint: "Someone else changes the Status, assignee or Comments of an Issue in My Issues.",
  },
};

/** Saves what the server says this browser's subscription is. */
const addDevice = (device: Device, quiet: boolean) =>
  AddDevice.make({ payload: device }).pipe(
    Command.match({
      onSuccess: () =>
        quiet ? Message.RefreshedDevice() : Message.AddedDevice({ device }),
      onFailure: (error) =>
        quiet
          ? Message.RefreshedDevice()
          : Message.FailedAddDevice({
              full: Predicate.isTagged(error, "DevicesFull"),
            }),
    })
  );

/** The server forgets the Device too; a failure leaves a push to 410. */
const removeDevice = (endpoint: string) =>
  RemoveDevice.make({ payload: { endpoint } }).pipe(
    Command.match({
      onSuccess: () => Message.RemovedDevice(),
      onFailure: () => Message.RemovedDevice(),
    })
  );

const settingsOf = (
  state: AsyncResult.AsyncResult<NotificationsState, unknown>
) => (AsyncResult.isSuccess(state) ? state.value.settings : null);

/** What this device's status says. */
const deviceText = (
  push: PushStateType | null,
  server: NotificationsState | null
) => {
  if (push === null || server === null) {
    return "Checking…";
  }

  if (Option.isNone(server.publicKey)) {
    return "Notifications aren’t set up on this server yet.";
  }

  if (push.support === "needsHomeScreen") {
    return "Add Padukan to your Home Screen first: tap Share, then Add to Home Screen. Open it from there and come back to this page.";
  }

  if (push.support === "unsupported") {
    return "This browser can’t show notifications.";
  }

  if (push.permission === "denied") {
    return "Notifications are blocked for Padukan. Allow them in your browser or phone settings, then reload.";
  }

  return push.device === null ? "Off on this device." : "On for this device.";
};

/**
 * The Notifications page (ADR 0019): turns Notifications on or off for
 * this device, sends a test, and picks which reasons send one. The reasons
 * are the User's, for every device.
 */
export const NotificationsPageNoDeps = Html.component({
  name: "NotificationsPage",
  props: Schema.Struct({}),
  model: Schema.Struct({
    /** This browser's side, once read. */
    push: Schema.NullOr(PushState),
    busy: Schema.Literals(["none", "on", "off", "test"]),
    /** A success to confirm, such as a sent test. */
    notice: Schema.NullOr(Schema.String),
    /** A failure, such as a refused permission. */
    alert: Schema.NullOr(Schema.String),
  }),
  message: NotificationsPageMessage,
  queries: {
    server: { query: GetNotifications, args: () => ({}) },
  },
}).make({
  init: ($) =>
    $.set({ push: null, busy: "none", notice: null, alert: null }).run(
      ReadPush.make({}).pipe(
        Command.map((state) => Message.ReadDevice({ state }))
      )
    ),
  update: {
    // A subscription the server forgot, such as after a failed push, is
    // told again whenever the page opens.
    ReadDevice: ($, { state }) =>
      state.device === null
        ? $.evolve({ push: state })
        : $.evolve({ push: state }).run(addDevice(state.device, true)),
    RefreshedDevice: ($) => $.model,
    ClickedTurnOn: ($) => {
      const server = AsyncResult.isSuccess($.queries.server)
        ? $.queries.server.value
        : null;

      if ($.model.busy !== "none" || server === null) {
        return $.model;
      }

      return Option.match(server.publicKey, {
        onNone: () => $.model,
        onSome: (publicKey) =>
          $.evolve({ busy: "on", notice: null, alert: null }).run(
            SubscribePush.make({ publicKey }).pipe(
              Command.map((result) => {
                if (result._tag === "Subscribed") {
                  return Message.Subscribed({ device: result.device });
                }

                return result._tag === "Denied"
                  ? Message.PushDenied()
                  : Message.PushFailed();
              })
            )
          ),
      });
    },
    Subscribed: ($, { device }) => $.run(addDevice(device, false)),
    PushDenied: ($) =>
      $.evolve({
        busy: "none",
        push:
          $.model.push === null
            ? null
            : { ...$.model.push, permission: "denied" },
      }),
    PushFailed: ($) =>
      $.evolve({
        busy: "none",
        alert: "Turning on notifications failed. Try again.",
      }),
    AddedDevice: ($, { device }) =>
      $.evolve({
        busy: "none",
        push: {
          support: "supported",
          permission: "granted",
          device,
        },
        notice: "Notifications are on for this device.",
      }),
    FailedAddDevice: ($, { full }) =>
      $.evolve({
        busy: "none",
        alert: full
          ? "Notifications already go to 10 devices. Turn them off on one first."
          : "Turning on notifications failed. Try again.",
      }).run(UnsubscribePush.make({}).pipe(Command.asNoop)),
    ClickedTurnOff: ($) =>
      $.model.busy === "none"
        ? $.evolve({ busy: "off", notice: null, alert: null }).run(
            UnsubscribePush.make({}).pipe(
              Command.map((endpoint) => Message.Unsubscribed({ endpoint }))
            )
          )
        : $.model,
    Unsubscribed: ($, { endpoint }) => {
      const known = endpoint ?? $.model.push?.device?.endpoint ?? null;

      // Nothing was subscribed, so the server has nothing to forget.
      return known === null
        ? $.evolve({
            busy: "none",
            push:
              $.model.push === null ? null : { ...$.model.push, device: null },
          })
        : $.run(removeDevice(known));
    },
    RemovedDevice: ($) =>
      $.evolve({
        busy: "none",
        push: $.model.push === null ? null : { ...$.model.push, device: null },
        notice: "Notifications are off for this device.",
      }),
    ClickedTest: ($) =>
      $.model.busy === "none"
        ? $.evolve({ busy: "test", notice: null, alert: null }).run(
            SendTestNotification.make({}).pipe(
              Command.match({
                onSuccess: ({ sent }) => Message.Tested({ sent }),
                onFailure: () => Message.FailedTest(),
              })
            )
          )
        : $.model,
    Tested: ($, { sent }) =>
      sent === 0
        ? $.evolve({
            busy: "none",
            alert:
              "No device took the test. Turn notifications off and on again.",
          })
        : $.evolve({
            busy: "none",
            notice:
              sent === 1 ? "Sent a test." : `Sent a test to ${sent} devices.`,
          }),
    FailedTest: ($) =>
      $.evolve({ busy: "none", alert: "Sending the test failed. Try again." }),
    ClickedSetting: ($, { reason }) => {
      const settings = settingsOf($.queries.server);

      if (settings === null) {
        return $.model;
      }

      const next: NotificationSettings = {
        ...settings,
        [reason]: !settings[reason],
      };

      return $.evolve({ notice: null, alert: null }).run(
        SetNotificationSettings.make({ payload: next }).pipe(
          Command.match({
            onSuccess: () => Message.SavedSetting(),
            onFailure: () => Message.FailedSetting(),
          })
        )
      );
    },
    SavedSetting: ($) => $.model,
    FailedSetting: ($) =>
      $.evolve({ alert: "Saving that setting failed. Try again." }),
  },
  head: () => [Head.title("Notifications")],
  view: (h, model) => {
    const server = AsyncResult.isSuccess(h.queries.server)
      ? h.queries.server.value
      : null;

    const ready =
      model.push !== null &&
      server !== null &&
      Option.isSome(server.publicKey) &&
      model.push.support === "supported" &&
      model.push.permission !== "denied";

    const on = model.push?.device !== null && model.push?.device !== undefined;

    /** A button that reads `busyLabel` while its own request runs. */
    const actionButton = (
      style: string,
      busy: typeof model.busy,
      label: string,
      busyLabel: string,
      message: typeof Message.Type
    ) =>
      h.button
        .class(style)
        .attrs({
          type: "button",
          "aria-busy": model.busy === busy ? "true" : undefined,
        })
        .on("click", message)
        .children(model.busy === busy ? busyLabel : label);

    const deviceActions = ready
      ? h.div
          .class("page-section-actions notifications-actions")
          .children(
            on
              ? [
                  actionButton(
                    "button button-quiet",
                    "test",
                    "Send a test",
                    "Sending…",
                    Message.ClickedTest()
                  ),
                  actionButton(
                    "button",
                    "off",
                    "Turn off",
                    "Turning off…",
                    Message.ClickedTurnOff()
                  ),
                ]
              : actionButton(
                  "button button-primary",
                  "on",
                  "Turn on notifications",
                  "Turning on…",
                  Message.ClickedTurnOn()
                )
          )
      : null;

    const settings = server?.settings ?? null;

    const settingRow = (reason: NotificationReason) => {
      const id = `notify-${reason}`;
      const checked = settings?.[reason] ?? false;

      return h.li
        .key(reason)
        .class("follow-row notification-setting")
        .children(
          h.button
            .class("follow-switch")
            .attrs({
              type: "button",
              role: "switch",
              "aria-checked": `${checked}`,
              "aria-labelledby": `${id}-label`,
              "aria-describedby": `${id}-hint`,
              disabled: settings === null ? "" : undefined,
            })
            .on("click", Message.ClickedSetting({ reason }))
            .children(
              h.span.class("follow-switch-track").attr("aria-hidden", "true")
            ),
          h.div
            .class("notification-setting-text")
            .children(
              h.span
                .class("notification-setting-label")
                .attr("id", `${id}-label`)
                .children(reasons[reason].label),
              h.span
                .class("muted notification-setting-hint")
                .attr("id", `${id}-hint`)
                .children(reasons[reason].hint)
            )
        );
    };

    return h.main
      .class("view view-narrow")
      .attr("aria-labelledby", "view-title")
      .children(
        h.header
          .class("view-header")
          .children(
            h.div
              .class("view-heading")
              .children(
                h.h1
                  .class("view-title")
                  .attr("id", "view-title")
                  .children("Notifications")
              )
          ),
        h.p
          .class("view-lede")
          .children(
            "Padukan can tell this phone or computer when an Issue needs you, even while the app is closed. It checks for changes every 5 minutes."
          ),
        // The live regions stay mounted; only what is in them changes.
        h.div
          .class("live-region")
          .attr("role", "status")
          .children(
            model.notice === null
              ? null
              : h.p.class("notice").children(model.notice)
          ),
        h.div
          .class("live-region")
          .attr("role", "alert")
          .children(
            model.alert === null
              ? null
              : h.p.class("alert").children(model.alert)
          ),
        h.section
          .class("page-section")
          .attr("aria-labelledby", "device-title")
          .children(
            h.h2
              .class("page-section-title")
              .attr("id", "device-title")
              .children("This device"),
            h.dl.class("facts").children(
              h.div
                .key("status")
                .class("fact")
                .children(
                  h.dt.children("Status"),
                  h.dd.children(deviceText(model.push, server))
                ),
              server === null
                ? null
                : h.div
                    .key("devices")
                    .class("fact")
                    .children(
                      h.dt.children("All devices"),
                      h.dd.children(
                        server.devices === 1
                          ? "1 device"
                          : `${server.devices} devices`
                      )
                    )
            ),
            deviceActions
          ),
        h.section
          .class("page-section")
          .attr("aria-labelledby", "reasons-title")
          .children(
            h.h2
              .class("page-section-title")
              .attr("id", "reasons-title")
              .children("Notify me about"),
            h.p
              .class("muted page-section-hint")
              .children("These apply to every device."),
            AsyncResult.match(h.queries.server, {
              onInitial: () => h.p.class("muted").children("Loading…"),
              onFailure: () =>
                h.p
                  .class("alert")
                  .attr("role", "alert")
                  .children(
                    "Couldn’t load your notification settings. Reload to try again."
                  ),
              onSuccess: () =>
                h.ul
                  .class("follow-list notification-settings")
                  .attr("aria-label", "Notify me about")
                  .children(NOTIFICATION_REASONS.map(settingRow)),
            })
          )
      );
  },
});

export const NotificationsPage = NotificationsPageNoDeps.pipe(
  Component.provide(GetNotifications.layer),
  Component.provide(SetNotificationSettings.layer),
  Component.provide(AddDevice.layer),
  Component.provide(RemoveDevice.layer),
  Component.provide(SendTestNotification.layer)
);
