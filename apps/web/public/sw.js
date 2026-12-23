// Padukan's service worker. It shows the Notifications the Worker pushes
// (ADR 0019) and opens the Issue a tap names. It caches nothing: the app
// needs its server anyway, and Lists come from D1 straight away.

const sw = globalThis;

/** What a push says when it can't be read. */
const FALLBACK = {
  title: "Padukan",
  body: "An Issue needs you.",
  url: "/",
  tag: "padukan",
};

sw.addEventListener("install", () => {
  sw.skipWaiting();
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(sw.clients.claim());
});

const readMessage = (event) => {
  try {
    const message = event.data?.json();

    return typeof message?.title === "string"
      ? { ...FALLBACK, ...message }
      : FALLBACK;
  } catch {
    return FALLBACK;
  }
};

// A push must show a Notification, or Safari stops sending them.
sw.addEventListener("push", (event) => {
  const message = readMessage(event);

  event.waitUntil(
    sw.registration.showNotification(message.title, {
      body: message.body,
      tag: message.tag,
      data: { url: message.url },
      icon: "/icons/icon-192.png",
    })
  );
});

/** Shows `path` in a Padukan window, opening one if none is open. */
const openPage = async (path) => {
  const url = new URL(path, sw.location.origin);
  const target = url.origin === sw.location.origin ? url.href : "/";

  const windows = await sw.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });

  const open = windows.find(
    (client) => new URL(client.url).origin === sw.location.origin
  );

  if (open === undefined) {
    await sw.clients.openWindow(target);

    return;
  }

  const focused = await open.focus();
  await focused.navigate(target);
};

sw.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openPage(event.notification.data?.url ?? "/"));
});

// The push service replaced the subscription: tell the Worker the new one.
// The old endpoint answers 410 Gone, and the Worker forgets it then.
const resubscribe = async (event) => {
  const old = event.oldSubscription;

  const subscription =
    event.newSubscription ??
    (old === null || old === undefined
      ? null
      : await sw.registration.pushManager.subscribe(old.options));

  if (subscription === null) {
    return;
  }

  const { endpoint, keys } = subscription.toJSON();

  await fetch("/api/notifications/devices", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ endpoint, p256dh: keys.p256dh, auth: keys.auth }),
  });
};

sw.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(resubscribe(event));
});
