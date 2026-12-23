import { Device } from "@padukan/domain";
import { Effect, Schema } from "effect";
import { Command } from "effect/ui";

/**
 * Whether this browser can show Notifications (ADR 0019). An iPhone or
 * iPad can only once Padukan is on the Home Screen and opened from there.
 */
export const PushSupport = Schema.Literals([
  "supported",
  "needsHomeScreen",
  "unsupported",
]);

export type PushSupport = typeof PushSupport.Type;

/** This browser's side of Notifications. */
export const PushState = Schema.Struct({
  support: PushSupport,
  permission: Schema.Literals(["default", "granted", "denied"]),
  /** This browser's push subscription, when it has one. */
  device: Schema.NullOr(Device),
});

export type PushState = typeof PushState.Type;

const unsupported: PushState = {
  support: "unsupported",
  permission: "default",
  device: null,
};

export const supportOf = (browser: {
  readonly hasPush: boolean;
  readonly appleMobile: boolean;
  readonly standalone: boolean;
}): PushSupport => {
  if (browser.hasPush) {
    return "supported";
  }

  return browser.appleMobile && !browser.standalone
    ? "needsHomeScreen"
    : "unsupported";
};

const currentSupport = (): PushSupport => {
  const nav = globalThis.navigator;

  return supportOf({
    hasPush:
      "serviceWorker" in nav &&
      "PushManager" in globalThis &&
      "Notification" in globalThis,
    // iPadOS says it is a Mac, but a Mac has no touch screen.
    appleMobile:
      /iPhone|iPad|iPod/u.test(nav.userAgent) ||
      (/Macintosh/u.test(nav.userAgent) && nav.maxTouchPoints > 1),
    standalone:
      globalThis.matchMedia("(display-mode: standalone)").matches ||
      ("standalone" in nav && nav.standalone === true),
  });
};

const deviceOf = (subscription: PushSubscription): Device => {
  const { keys } = subscription.toJSON();

  return {
    endpoint: subscription.endpoint,
    p256dh: keys?.p256dh ?? "",
    auth: keys?.auth ?? "",
  };
};

const fromBase64Url = (value: string) => {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");

  return Uint8Array.from(globalThis.atob(base64), (c) => c.codePointAt(0) ?? 0);
};

const sameKey = (subscription: PushSubscription, key: Uint8Array) => {
  const current = subscription.options.applicationServerKey;

  return (
    current !== null &&
    new Uint8Array(current).every((byte, i) => byte === key[i]) &&
    current.byteLength === key.length
  );
};

/** This browser's push subscription, or null when it has none. */
const currentSubscription = async () => {
  const registration =
    await globalThis.navigator.serviceWorker.getRegistration("/");

  return (await registration?.pushManager.getSubscription()) ?? null;
};

/** Registers the service worker that shows Notifications. Called by main.ts. */
export const registerServiceWorker = (navigator: Navigator) => {
  if ("serviceWorker" in navigator) {
    // Without it the page still works; it just can't show Notifications.
    navigator.serviceWorker.register("/sw.js").catch(() => null);
  }
};

/** Reads whether this browser can show Notifications, and its subscription. */
export const ReadPush = Command.make("web/ReadPush", { args: {} }, () =>
  Effect.tryPromise(async (): Promise<PushState> => {
    const support = currentSupport();

    if (support !== "supported") {
      return { ...unsupported, support };
    }

    const subscription = await currentSubscription();

    return {
      support,
      permission: globalThis.Notification.permission,
      device: subscription === null ? null : deviceOf(subscription),
    };
  }).pipe(Effect.orElseSucceed(() => unsupported))
);

export type Subscribed =
  | { readonly _tag: "Subscribed"; readonly device: Device }
  | { readonly _tag: "Denied" }
  | { readonly _tag: "Failed" };

/**
 * Asks for permission, then subscribes this browser with the server's VAPID
 * key. It runs from a click: Safari asks only in answer to one.
 */
export const SubscribePush = Command.make(
  "web/SubscribePush",
  { args: { publicKey: Schema.String } },
  ({ publicKey }) =>
    Effect.tryPromise(async (): Promise<Subscribed> => {
      const permission = await globalThis.Notification.requestPermission();

      if (permission !== "granted") {
        return { _tag: "Denied" };
      }

      const ready = await globalThis.navigator.serviceWorker.ready;
      const key = fromBase64Url(publicKey);
      const existing = await ready.pushManager.getSubscription();

      if (existing !== null && sameKey(existing, key)) {
        return { _tag: "Subscribed", device: deviceOf(existing) };
      }

      // Made with another server key: it can't take this server's pushes.
      await existing?.unsubscribe();

      const subscription = await ready.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: key,
      });

      return { _tag: "Subscribed", device: deviceOf(subscription) };
    }).pipe(Effect.orElseSucceed((): Subscribed => ({ _tag: "Failed" })))
);

/** Ends this browser's subscription. Succeeds with its endpoint, if any. */
export const UnsubscribePush = Command.make(
  "web/UnsubscribePush",
  { args: {} },
  () =>
    Effect.tryPromise(async () => {
      const subscription = await currentSubscription();

      if (subscription === null) {
        return null;
      }

      await subscription.unsubscribe();

      return subscription.endpoint;
    }).pipe(Effect.orElseSucceed(() => null))
);
