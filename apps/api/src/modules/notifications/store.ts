import { D1Client } from "@effect/sql-d1";
import type {
  ConnectionId,
  Device,
  NotificationSettings,
} from "@padukan/domain";
import {
  DEVICE_LIMIT,
  defaultNotificationSettings,
  DevicesFull,
  IssueId,
  SourceId,
  UserId,
} from "@padukan/domain";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";
import { SecureRandom } from "effect/crypto";

import type { IssueChange } from "../issues/store.ts";
import { OPEN, persistenceDefect } from "../issues/store.ts";

/** A Device as the Notifier sends to it. */
export interface StoredDevice extends Device {
  readonly id: string;
}

export interface StoreShape {
  /** The User's settings, or the defaults until they change one. */
  readonly settings: (input: {
    readonly userId: UserId;
  }) => Effect.Effect<NotificationSettings>;
  readonly setSettings: (input: {
    readonly userId: UserId;
    readonly settings: NotificationSettings;
  }) => Effect.Effect<NotificationSettings>;
  readonly devices: (input: {
    readonly userId: UserId;
  }) => Effect.Effect<readonly StoredDevice[]>;
  /**
   * Adds a Device, or refreshes its keys. An endpoint signed in as another
   * User moves to this one, since one browser has one subscription.
   */
  readonly addDevice: (input: {
    readonly userId: UserId;
    readonly device: Device;
  }) => Effect.Effect<void, DevicesFull>;
  /** An endpoint that isn't the User's changes nothing. */
  readonly removeDevice: (input: {
    readonly userId: UserId;
    readonly endpoint: string;
  }) => Effect.Effect<void>;
  /** Forgets a Device its push service no longer knows. */
  readonly forgetDevice: (input: {
    readonly id: string;
  }) => Effect.Effect<void>;
  /**
   * The Connection the cron syncs next (ADR 0019): of a User with a
   * Device, not Native, not waiting on a reconnect, and neither synced nor
   * tried since `before`. The one that waited longest comes first.
   */
  readonly dueConnection: (input: {
    readonly before: DateTime.Utc;
  }) => Effect.Effect<
    Option.Option<{
      readonly connectionId: ConnectionId;
      readonly userId: UserId;
    }>
  >;
  /** Records that the cron tried the Connection, whatever came of it. */
  readonly triedConnection: (input: {
    readonly connectionId: ConnectionId;
    readonly at: DateTime.Utc;
  }) => Effect.Effect<void>;
  /**
   * The open Issues whose date Snooze ended after `from` and by `to`, of
   * Users with a Device, grouped by User.
   */
  readonly endedSnoozes: (input: {
    readonly from: DateTime.Utc;
    readonly to: DateTime.Utc;
  }) => Effect.Effect<ReadonlyMap<UserId, readonly IssueChange[]>>;
}

export class Store extends Context.Service<Store, StoreShape>()(
  "@api/notifications/store"
) {}

/** Snoozes one minute notifies at most, so a busy minute stays cheap. */
export const ENDED_SNOOZE_LIMIT = 50;

const SettingsRow = Schema.Struct({
  needsReply: Schema.Finite,
  assigned: Schema.Finite,
  snoozeEnded: Schema.Finite,
  changed: Schema.Finite,
});

const EndedRow = Schema.Struct({
  userId: UserId,
  id: IssueId,
  sourceId: SourceId,
  key: Schema.String,
  title: Schema.String,
});

const bit = (value: boolean) => (value ? 1 : 0);

export const make = Effect.gen(function* () {
  const d1 = yield* D1Client.D1Client;
  const random = yield* SecureRandom.SecureRandom;
  const decodeSettings = Schema.decodeUnknownEffect(Schema.Array(SettingsRow));
  const decodeEnded = Schema.decodeUnknownEffect(Schema.Array(EndedRow));

  return Store.of({
    settings: ({ userId }) =>
      d1`SELECT needs_reply, assigned, snooze_ended, changed
          FROM notification_setting WHERE user_id = ${userId}`.pipe(
        Effect.flatMap(decodeSettings),
        Effect.map(([row]) =>
          row === undefined
            ? defaultNotificationSettings
            : {
                needsReply: row.needsReply === 1,
                assigned: row.assigned === 1,
                snoozeEnded: row.snoozeEnded === 1,
                changed: row.changed === 1,
              }
        ),
        Effect.catchTags({
          SqlError: persistenceDefect("notifications.store.settings"),
          SchemaError: persistenceDefect("notifications.store.settings"),
        })
      ),

    setSettings: ({ userId, settings }) => {
      const row = {
        needsReply: bit(settings.needsReply),
        assigned: bit(settings.assigned),
        snoozeEnded: bit(settings.snoozeEnded),
        changed: bit(settings.changed),
      };

      return d1`INSERT INTO notification_setting ${d1.insert({ userId, ...row })}
          ON CONFLICT (user_id) DO UPDATE SET ${d1.update(row, [])}`.pipe(
        Effect.as(settings),
        Effect.catchTag(
          "SqlError",
          persistenceDefect("notifications.store.setSettings")
        )
      );
    },

    devices: ({ userId }) =>
      d1<StoredDevice>`SELECT id, endpoint, p256dh, auth FROM push_device
          WHERE user_id = ${userId} ORDER BY created_at`.pipe(
        Effect.catchTag(
          "SqlError",
          persistenceDefect("notifications.store.devices")
        )
      ),

    addDevice: ({ userId, device }) =>
      Effect.gen(function* () {
        const [others] = yield* d1<{ n: number }>`SELECT COUNT(*) AS n
            FROM push_device
            WHERE user_id = ${userId} AND endpoint != ${device.endpoint}`;

        if ((others?.n ?? 0) >= DEVICE_LIMIT) {
          return yield* new DevicesFull({ limit: DEVICE_LIMIT });
        }

        return yield* d1`INSERT INTO push_device ${d1.insert({
          id: yield* random.uuidV4(),
          userId,
          endpoint: device.endpoint,
          p256dh: device.p256dh,
          auth: device.auth,
          createdAt: DateTime.formatIso(yield* DateTime.now),
        })} ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id,
            p256dh = excluded.p256dh, auth = excluded.auth`.pipe(Effect.asVoid);
      }).pipe(
        Effect.catchTag(
          "SqlError",
          persistenceDefect("notifications.store.addDevice")
        )
      ),

    removeDevice: ({ userId, endpoint }) =>
      d1`DELETE FROM push_device
          WHERE user_id = ${userId} AND endpoint = ${endpoint}`.pipe(
        Effect.asVoid,
        Effect.catchTag(
          "SqlError",
          persistenceDefect("notifications.store.removeDevice")
        )
      ),

    forgetDevice: ({ id }) =>
      d1`DELETE FROM push_device WHERE id = ${id}`.pipe(
        Effect.asVoid,
        Effect.catchTag(
          "SqlError",
          persistenceDefect("notifications.store.forgetDevice")
        )
      ),

    dueConnection: ({ before }) =>
      d1<{
        connectionId: ConnectionId;
        userId: UserId;
      }>`SELECT c.id AS connection_id, c.user_id FROM connection c
          LEFT JOIN credential k ON k.id = c.credential_id
          WHERE c.provider != 'native'
            AND (k.status IS NULL OR k.status = 'active')
            AND EXISTS (SELECT 1 FROM push_device d WHERE d.user_id = c.user_id)
            AND max(COALESCE(c.last_synced_at, ''), COALESCE(c.background_sync_at, ''))
              <= ${DateTime.formatIso(before)}
          ORDER BY max(COALESCE(c.last_synced_at, ''), COALESCE(c.background_sync_at, ''))
          LIMIT 1`.pipe(
        Effect.map(([row]) => Option.fromNullOr(row ?? null)),
        Effect.catchTag(
          "SqlError",
          persistenceDefect("notifications.store.dueConnection")
        )
      ),

    triedConnection: ({ connectionId, at }) =>
      d1`UPDATE connection SET background_sync_at = ${DateTime.formatIso(at)}
          WHERE id = ${connectionId}`.pipe(
        Effect.asVoid,
        Effect.catchTag(
          "SqlError",
          persistenceDefect("notifications.store.triedConnection")
        )
      ),

    endedSnoozes: ({ from, to }) =>
      d1`SELECT c.user_id, i.id, i.source_id, i.key, i.title FROM issue i
          JOIN connection c ON c.id = i.connection_id
          WHERE i.snoozed = 1 AND i.removed = 0 AND ${d1.literal(OPEN)}
            AND i.snoozed_until > ${DateTime.formatIso(from)}
            AND i.snoozed_until <= ${DateTime.formatIso(to)}
            AND EXISTS (SELECT 1 FROM push_device d WHERE d.user_id = c.user_id)
          ORDER BY i.snoozed_until
          LIMIT ${ENDED_SNOOZE_LIMIT}`.pipe(
        Effect.flatMap(decodeEnded),
        Effect.map((rows) => {
          const byUser = new Map<UserId, IssueChange[]>();

          for (const row of rows) {
            const changes = byUser.get(row.userId) ?? [];

            changes.push({
              issueId: row.id,
              sourceId: row.sourceId,
              key: row.key,
              title: row.title,
              reasons: ["snoozeEnded"],
            });
            byUser.set(row.userId, changes);
          }

          return byUser;
        }),
        Effect.catchTags({
          SqlError: persistenceDefect("notifications.store.endedSnoozes"),
          SchemaError: persistenceDefect("notifications.store.endedSnoozes"),
        })
      ),
  });
});

export const layer = Layer.effect(Store, make);
