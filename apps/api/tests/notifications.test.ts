/// <reference types="node" />
import type { Device, UserId } from "@padukan/domain";
import {
  DEVICE_LIMIT,
  defaultNotificationSettings,
  IssueId,
} from "@padukan/domain";
import { DateTime, Effect, Layer, Option } from "effect";
import { SecureRandom } from "effect/crypto";
import { describe, expect, it } from "vite-plus/test";

import type { IssueChange } from "../src/modules/issues/store.ts";
import * as Sync from "../src/modules/issues/sync.ts";
import * as Cron from "../src/modules/notifications/cron.ts";
import * as Notifier from "../src/modules/notifications/notifier.ts";
import * as NotificationStore from "../src/modules/notifications/store.ts";
import type { PushMessage } from "../src/modules/notifications/web-push.ts";
import * as WebPush from "../src/modules/notifications/web-push.ts";
import {
  comment,
  connectionOf,
  me,
  pulled,
  setup as setupIssues,
  someoneElse,
  sourceOf,
} from "./support/issue-store.ts";

const reasonsOf = (result: { readonly changes: readonly IssueChange[] }) =>
  result.changes.map((change) => change.reasons);

describe("what sync reports for Notifications", () => {
  it("reports nothing on a first pull or for an Action's own result", async () => {
    const { upsert } = setupIssues();

    await expect(
      upsert(pulled(), { markUnread: false })
    ).resolves.toStrictEqual({
      written: 1,
      changes: [],
    });
  });

  it("reports someone else's Comment on the User's Issue as needing a reply", async () => {
    const { upsert } = setupIssues();
    await upsert(pulled(), { markUnread: false });

    const theirs = await upsert(pulled({ latestComment: comment(5, false) }), {
      markUnread: true,
    });

    expect(reasonsOf(theirs)).toStrictEqual([["needsReply", "changed"]]);
    expect(theirs.changes[0]).toMatchObject({
      key: "ENG-1",
      title: "Retry webhook deliveries",
      sourceId: sourceOf(1),
    });

    const mine = await upsert(pulled({ latestComment: comment(9, true) }), {
      markUnread: true,
    });

    expect(reasonsOf(mine)).toStrictEqual([]);
  });

  it("reports a new mention as needing a reply, once", async () => {
    const { upsert } = setupIssues();
    const notMine = pulled({ assigneeExternalId: Option.none() });

    const mention = await upsert(notMine, {
      markUnread: true,
      mentioned: true,
    });

    expect(reasonsOf(mention)).toStrictEqual([["needsReply"]]);

    const again = await upsert(
      pulled({ assigneeExternalId: Option.none(), title: "Renamed" }),
      { markUnread: true, mentioned: true }
    );

    expect(reasonsOf(again)).toStrictEqual([]);
  });

  it("reports an Issue newly assigned to the Identity", async () => {
    const { upsert } = setupIssues();

    await upsert(pulled({ assigneeExternalId: Option.some("someone") }), {
      markUnread: false,
      followed: true,
    });

    const assigned = await upsert(pulled(), {
      markUnread: true,
      followed: true,
    });

    expect(reasonsOf(assigned)).toStrictEqual([["assigned", "changed"]]);
  });

  it("leaves out changes to Issues that aren't the User's", async () => {
    const { upsert } = setupIssues();
    const theirs = { assigneeExternalId: Option.some("someone") };

    await upsert(pulled(theirs), { markUnread: false, followed: true });

    const changed = await upsert(
      pulled({ ...theirs, status: { ...pulled().status, externalId: "x" } }),
      { markUnread: true, followed: true }
    );

    expect(reasonsOf(changed)).toStrictEqual([]);
  });

  it("reports a Snooze that a change ended early", async () => {
    const { upsert, run, idOf } = setupIssues();
    await upsert(pulled(), { markUnread: false });

    await run((store) =>
      Effect.gen(function* () {
        yield* store.snooze({
          userId: me,
          ids: [yield* Effect.promise(async () => await idOf())],
          snooze: Option.some({ until: Option.none() }),
        });
      })
    );

    const changed = await upsert(pulled({ latestComment: comment(5, false) }), {
      markUnread: true,
    });

    expect(reasonsOf(changed)).toStrictEqual([
      ["needsReply", "snoozeEnded", "changed"],
    ]);
  });
});

const device = (n: number): Device => ({
  endpoint: `https://push.example/${n}`,
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
});

const change = (
  n: number,
  reasons: IssueChange["reasons"] = ["needsReply"]
): IssueChange => ({
  issueId: IssueId.make(`00000000-0000-4000-8000-00000000030${n}`),
  sourceId: sourceOf(1),
  key: `ENG-${n}`,
  title: `Issue ${n}`,
  reasons,
});

/**
 * The Notifications Store and Notifier over the test database, with a
 * push service that records each message. An endpoint in `gone` is one
 * the push service has forgotten.
 */
const setup = (
  options: { readonly keys?: boolean; readonly gone?: readonly string[] } = {}
) => {
  const issues = setupIssues();
  const sent: { endpoint: string; message: PushMessage }[] = [];

  const push = Layer.succeed(WebPush.WebPush, {
    publicKey: options.keys === false ? Option.none() : Option.some("key"),
    send: (target, message) =>
      Effect.sync(() => {
        if (options.gone?.includes(target.endpoint) === true) {
          return "gone" as const;
        }

        sent.push({ endpoint: target.endpoint, message });

        return "sent" as const;
      }),
  });

  const layer = Notifier.layer.pipe(
    Layer.provideMerge(NotificationStore.layer),
    Layer.provideMerge(push),
    Layer.provide(Layer.mergeAll(issues.layer, SecureRandom.layerWebCrypto))
  );

  const run = async <A, E>(
    effect: Effect.Effect<
      A,
      E,
      NotificationStore.Store | Notifier.Notifier | WebPush.WebPush
    >
  ) => await Effect.runPromise(Effect.provide(effect, layer));

  const store = async <A, E>(
    f: (s: NotificationStore.StoreShape) => Effect.Effect<A, E>
  ) => await run(Effect.flatMap(Effect.service(NotificationStore.Store), f));

  const notify = async (userId: UserId, changes: readonly IssueChange[]) => {
    await run(
      Effect.flatMap(Effect.service(Notifier.Notifier), (n) =>
        n.notify({ userId, changes })
      )
    );
  };

  return { ...issues, layer, run, store, notify, sent };
};

describe("the Notifier", () => {
  it("sends each Issue to each of the User's Devices, saying why", async () => {
    const { store, notify, sent } = setup();
    await store((s) => s.addDevice({ userId: me, device: device(1) }));
    await store((s) => s.addDevice({ userId: me, device: device(2) }));
    await store((s) => s.addDevice({ userId: someoneElse, device: device(3) }));

    await notify(me, [change(1, ["needsReply", "changed"])]);

    expect(sent.map((s) => s.endpoint)).toStrictEqual([
      "https://push.example/1",
      "https://push.example/2",
    ]);
    expect(sent[0]?.message).toStrictEqual({
      title: "Needs your reply · ENG-1",
      body: "Issue 1",
      url: `/sources/${sourceOf(1)}?issue=${change(1).issueId}`,
      tag: change(1).issueId,
    });
  });

  it("names the first reason the User wants, and skips the rest", async () => {
    const { store, notify, sent } = setup();
    await store((s) => s.addDevice({ userId: me, device: device(1) }));
    await store((s) =>
      s.setSettings({
        userId: me,
        settings: { ...defaultNotificationSettings, needsReply: false },
      })
    );

    await notify(me, [
      change(1, ["needsReply", "changed"]),
      change(2, ["assigned", "changed"]),
    ]);

    // Every change is off by default, and replies are off now.
    expect(sent.map((s) => s.message.title)).toStrictEqual([
      "Assigned to you · ENG-2",
    ]);
  });

  it("sums up more Issues than it sends one by one", async () => {
    const { store, notify, sent } = setup();
    await store((s) => s.addDevice({ userId: me, device: device(1) }));

    await notify(
      me,
      [1, 2, 3, 4].map((n) => change(n))
    );

    expect(sent.map((s) => s.message)).toStrictEqual([
      {
        title: "4 Issues need your reply",
        body: "ENG-1, ENG-2, ENG-3, ENG-4",
        url: "/needs-reply",
        tag: "summary",
      },
    ]);
  });

  it("forgets a Device its push service no longer knows", async () => {
    const { store, notify } = setup({ gone: ["https://push.example/1"] });
    await store((s) => s.addDevice({ userId: me, device: device(1) }));
    await store((s) => s.addDevice({ userId: me, device: device(2) }));

    await notify(me, [change(1)]);

    const left = await store((s) => s.devices({ userId: me }));

    expect(left.map((d) => d.endpoint)).toStrictEqual([
      "https://push.example/2",
    ]);
  });

  it("sends nothing from a server without VAPID keys", async () => {
    const { store, notify, sent, run } = setup({ keys: false });
    await store((s) => s.addDevice({ userId: me, device: device(1) }));

    await notify(me, [change(1)]);

    expect(sent).toStrictEqual([]);

    const tested = await run(
      Effect.flatMap(Effect.service(Notifier.Notifier), (n) =>
        n.test({ userId: me }).pipe(Effect.flip)
      )
    );

    expect(tested._tag).toBe("NotificationsUnavailable");
  });
});

describe("Devices", () => {
  it("moves an endpoint to the User who subscribed it last", async () => {
    const { store } = setup();
    await store((s) => s.addDevice({ userId: someoneElse, device: device(1) }));
    await store((s) =>
      s.addDevice({ userId: me, device: { ...device(1), auth: "new" } })
    );

    const [moved] = await store((s) => s.devices({ userId: me }));

    expect(moved?.auth).toBe("new");
    await expect(
      store((s) => s.devices({ userId: someoneElse }))
    ).resolves.toStrictEqual([]);
  });

  it("keeps at most the limit, but refreshes one it holds", async () => {
    const { store, run } = setup();

    await run(
      Effect.flatMap(Effect.service(NotificationStore.Store), (s) =>
        Effect.forEach(
          Array.from({ length: DEVICE_LIMIT }, (_, n) => device(n)),
          (one) => s.addDevice({ userId: me, device: one })
        )
      )
    );

    const full = await run(
      Effect.flatMap(Effect.service(NotificationStore.Store), (s) =>
        s.addDevice({ userId: me, device: device(99) }).pipe(Effect.flip)
      )
    );

    expect(full._tag).toBe("DevicesFull");
    await store((s) => s.addDevice({ userId: me, device: device(0) }));
  });

  it("removes only the User's own endpoint", async () => {
    const { store } = setup();
    await store((s) => s.addDevice({ userId: me, device: device(1) }));
    await store((s) =>
      s.removeDevice({ userId: someoneElse, endpoint: device(1).endpoint })
    );

    await expect(store((s) => s.devices({ userId: me }))).resolves.toHaveLength(
      1
    );

    await store((s) =>
      s.removeDevice({ userId: me, endpoint: device(1).endpoint })
    );

    await expect(
      store((s) => s.devices({ userId: me }))
    ).resolves.toStrictEqual([]);
  });
});

const NOW = DateTime.makeUnsafe(Date.UTC(2026, 11, 23, 9, 0));

const minutesAgo = (minutes: number) =>
  DateTime.formatIso(DateTime.subtractDuration(NOW, `${minutes} minutes`));

/** The cron over the test database, with a Sync that records its calls. */
const setupCron = () => {
  const notifications = setup();
  const synced: string[] = [];

  const sync = Layer.succeed(Sync.Sync, {
    sync: ({ connectionId }) =>
      Effect.sync(() => {
        synced.push(connectionId);

        return { outcome: "synced", changed: 0, more: false } as const;
      }),
  });

  const fire = async () => {
    await Effect.runPromise(
      Effect.provide(
        Cron.fire(DateTime.toEpochMillis(NOW)),
        Layer.mergeAll(notifications.layer, sync)
      )
    );
  };

  const lastSynced = (n: number, at: string | null) =>
    notifications.sqlite
      .prepare("UPDATE connection SET last_synced_at = ? WHERE id = ?")
      .run(at, connectionOf(n));

  return { ...notifications, synced, fire, lastSynced };
};

describe("the cron", () => {
  it("syncs nothing for Users without a Device", async () => {
    const { fire, synced } = setupCron();

    await fire();

    expect(synced).toStrictEqual([]);
  });

  it("syncs the Connection that waited longest, once each in a while", async () => {
    const { fire, synced, store, lastSynced } = setupCron();
    await store((s) => s.addDevice({ userId: me, device: device(1) }));
    await store((s) => s.addDevice({ userId: someoneElse, device: device(2) }));
    lastSynced(1, minutesAgo(10));
    lastSynced(2, minutesAgo(20));

    await fire();
    await fire();
    await fire();

    // The first fire tried 2, the second 1, and both are fresh now.
    expect(synced).toStrictEqual([connectionOf(2), connectionOf(1)]);
  });

  it("leaves a Connection an open tab synced recently", async () => {
    const { fire, synced, store, lastSynced } = setupCron();
    await store((s) => s.addDevice({ userId: me, device: device(1) }));
    lastSynced(1, minutesAgo(2));

    await fire();

    expect(synced).toStrictEqual([]);
  });

  it("skips a Connection that waits on a reconnect", async () => {
    const { fire, synced, store, sqlite } = setupCron();
    await store((s) => s.addDevice({ userId: me, device: device(1) }));
    sqlite
      .prepare(
        `INSERT INTO credential (id, user_id, provider, access_token_enc, status,
           created_at, updated_at)
         VALUES ('cred', ?, 'linear', 'x', 'needs_reconnect', ?, ?)`
      )
      .run(me, minutesAgo(60), minutesAgo(60));
    sqlite
      .prepare("UPDATE connection SET credential_id = 'cred' WHERE id = ?")
      .run(connectionOf(1));

    await fire();

    expect(synced).toStrictEqual([]);
  });

  it("tells of a date Snooze that ended in the minute before it fired", async () => {
    const { fire, store, sent, upsert, sqlite, lastSynced } = setupCron();
    await store((s) => s.addDevice({ userId: me, device: device(1) }));
    lastSynced(1, minutesAgo(0));
    await upsert(pulled(), { markUnread: false });
    await upsert(pulled({ externalId: "issue-2", key: "ENG-2" }), {
      markUnread: false,
    });
    sqlite
      .prepare(
        "UPDATE issue SET snoozed = 1, snoozed_until = ? WHERE external_id = ?"
      )
      .run(minutesAgo(0.5), "issue-1");
    sqlite
      .prepare(
        "UPDATE issue SET snoozed = 1, snoozed_until = ? WHERE external_id = ?"
      )
      .run(minutesAgo(3), "issue-2");

    await fire();

    expect(sent.map((s) => s.message.title)).toStrictEqual([
      "Back from snooze · ENG-1",
    ]);
  });
});
