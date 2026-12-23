# Push Notifications from a Cron Trigger that syncs in the background

**Status:** proposed. The owner chose the four reasons as settings and a background sync about every 5 minutes on 2026-12-23. How the Cron Trigger spreads that sync, and the rest below, wait for the owner.

This amends [ADR 0004](./0004-polling-first-sync.md), which had no syncing while no tab is open.

Padukan installs as a PWA and sends Web Push **Notifications** to a **User**'s **Devices**. On an iPhone, that works only for the app added to the Home Screen (iOS 16.4 or later).

- **What notifies.** Every sync's upsert reports the changes it marked **Unread**, with their reasons. The **User** turns each reason on or off, and the settings apply to every **Device**:
  - **Needs reply** (on): a new **Comment** by someone else on an **Issue** assigned to the **Identity** or with a **Mention**, or a new **Mention**.
  - **Assigned to you** (on): an **Issue** newly assigned to the **Identity**.
  - **Snooze ends** (on): a change ended a **Snooze**, or its date came.
  - **Every change** (off): any change to an **Issue** assigned to the **Identity**.
  - A first pull and an **Action**'s own result notify nothing, as they mark nothing **Unread** ([ADR 0012](./0012-unread-issues.md)).
- **How often.** One Cron Trigger fires every minute. Each run syncs the one **Connection** that waited longest, if it was last synced or tried over 270 s ago, so each **Connection** of 5 is synced about every 5 minutes. Only **Users** with a **Device** count. Native **Connections** and **Credentials** that need reconnecting are skipped. A run also notifies the date **Snoozes** that ended in the last minute.
- **How many.** Up to 3 changes from one sync get a **Notification** each. More get one summary that opens Needs reply or My Issues. A **User** has at most 10 **Devices**.
- **How it is sent.** The Worker encrypts each message itself (RFC 8291, `aes128gcm`) and signs a VAPID token (RFC 8292), with `effect/crypto`. A push service that answers 404 or 410 makes Padukan forget the **Device**. Without `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`, nothing is sent and the page says so.
- **The service worker** caches nothing. It shows each push, since Safari stops sending to a page that doesn't, and a tap opens the **Issue** in its **Source**.

**Revisit when:**

- More than 5 **Connections** are due at once often enough that each waits much longer than 5 minutes. Syncing two per run, or webhooks, would fix it.
- A cron run goes over 10 ms of CPU, which a cold isolate already can ([measurements](../engineering/cpu.md)).
- Webhooks arrive. They would notify within seconds and replace the background sync.
- A **User** wants settings per **Device**, or quiet hours.

## Considered Options

- **Sync every Connection on each run every 5 minutes.** Rejected: one run would do the work of several requests, past the 10 ms CPU and 50 subrequest limits.
- **One Cron Trigger per Connection, or per User.** Rejected: the Free plan allows 5 Cron Triggers per account.
- **Notify only while a tab is open, from the web app's poll.** Rejected: a phone has no open tab, which is the point.
- **A Web Push library.** Rejected: the libraries need Node's `crypto`. The Worker already has `effect/crypto` over WebCrypto, which costs little CPU.

## Consequences

- Migration `0014` adds `push_device`, `notification_setting` and `connection.background_sync_at`.
- The Worker runs about 1,440 more invocations a day, well inside 100k.
- Setting up a server needs one VAPID key pair ([releases](../engineering/releases.md#notification-keys)).
