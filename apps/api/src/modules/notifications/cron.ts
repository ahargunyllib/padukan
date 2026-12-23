import { DateTime, Duration, Effect, Option } from "effect";

import * as Sync from "../issues/sync.ts";
import * as Notifier from "./notifier.ts";
import * as Store from "./store.ts";

/** The Cron Trigger: every minute, one Connection at a time (ADR 0019). */
export const SCHEDULE = "* * * * *";

/**
 * A Connection synced or tried this recently waits. With 5 Connections,
 * each is synced every 5 minutes while no tab is open; an open tab's own
 * polls keep them fresher than this, so the cron leaves them alone.
 */
export const BACKGROUND_EVERY = Duration.seconds(270);

/** The minute one fire looks back over for Snoozes that ended. */
const FIRE_EVERY = Duration.minutes(1);

/**
 * One fire of the Cron Trigger, at `scheduledTime` (ADR 0019). It syncs
 * the one Connection that waited longest, so it stays within one sync's
 * CPU and subrequests, like a poll from the web app: the sync notifies
 * about what changed. Then it notifies about the date Snoozes that ended
 * in the minute before `scheduledTime`. Fires are a minute apart, so each
 * Snooze is told once. A fire that never ran tells none, and the Issue is
 * still Unread in the app.
 */
export const fire = Effect.fn("notifications.cron.fire")(function* (
  scheduledTime: number
) {
  const store = yield* Store.Store;
  const sync = yield* Sync.Sync;
  const notifier = yield* Notifier.Notifier;
  const now = DateTime.makeUnsafe(scheduledTime);

  const due = yield* store.dueConnection({
    before: DateTime.subtractDuration(now, BACKGROUND_EVERY),
  });

  if (Option.isSome(due)) {
    yield* store.triedConnection({
      connectionId: due.value.connectionId,
      at: now,
    });
    yield* sync
      .sync(due.value)
      .pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("notifications.cron sync failed", cause)
        )
      );
  }

  const ended = yield* store.endedSnoozes({
    from: DateTime.subtractDuration(now, FIRE_EVERY),
    to: now,
  });

  for (const [userId, changes] of ended) {
    yield* notifier.notify({ userId, changes });
  }
});
