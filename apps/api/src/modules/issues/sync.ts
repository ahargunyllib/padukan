import type { SyncResult } from "@padukan/api";
import type {
  ConnectionId,
  ConnectionNotFound,
  ProviderError,
  UserId,
} from "@padukan/domain";
import type { PullPage } from "@padukan/providers";
import { Context, DateTime, Duration, Effect, Layer, Option } from "effect";
import { SecureRandom } from "effect/crypto";

import * as ConnectionStore from "../connections/store";
import * as TokenService from "../connections/token-service";
import * as Notifier from "../notifications/notifier";
import * as Store from "./store";

/** A Connection synced this recently is left alone. Guards tabs and refocus. */
export const FRESH_FOR = Duration.seconds(30);

/** Re-read this much before the cursor, for clock skew and late writes. */
export const OVERLAP = Duration.minutes(2);

/** Pages per request. The next poll continues from the cursor. */
export const MAX_PAGES = 3;

/**
 * How far back sync reads Done and Canceled Issues. A first pull reads only
 * open ones, so a large Source fills in fast; its cursor then goes back this
 * far, and the next polls read the Issues closed since.
 */
export const CLOSED_WINDOW = Duration.days(90);

export interface SyncShape {
  readonly sync: (input: {
    readonly userId: UserId;
    readonly connectionId: ConnectionId;
  }) => Effect.Effect<SyncResult, ConnectionNotFound | ProviderError>;
}

export class Sync extends Context.Service<Sync, SyncShape>()(
  "@api/issues/sync"
) {}

/** The newest `updatedAt` seen, so the next pull starts there. */
const latest = (page: PullPage, since: Option.Option<DateTime.Utc>) => {
  let cursor = since;

  for (const issue of page.issues) {
    cursor = Option.some(
      Option.match(cursor, {
        onNone: () => issue.updatedAt,
        onSome: (current) => DateTime.max(current, issue.updatedAt),
      })
    );
  }

  return cursor;
};

/** External ids of the Followed Sources. */
const followedIn = (sources: ReadonlyMap<string, Store.SyncSource>) =>
  [...sources].flatMap(([externalId, source]) =>
    source.followed ? [externalId] : []
  );

/**
 * The newest Comment time on a page. A Provider can return an Issue for a
 * new Comment without moving its `updatedAt` (Linear), so once the pull is
 * read to the end the cursor moves past it too, and the Issue stops
 * coming back.
 */
const latestComment = (page: PullPage, since: Option.Option<DateTime.Utc>) => {
  let cursor = since;

  for (const issue of page.issues) {
    for (const comment of Option.toArray(issue.latestComment)) {
      cursor = Option.some(
        Option.match(cursor, {
          onNone: () => comment.createdAt,
          onSome: (current) => DateTime.max(current, comment.createdAt),
        })
      );
    }
  }

  return cursor;
};

const hasUnknownSource = (
  page: PullPage,
  sources: ReadonlyMap<string, unknown>
) =>
  [...page.issues, ...page.mentioned].some(
    (issue) => !sources.has(issue.sourceExternalId)
  );

export const make = Effect.gen(function* () {
  const store = yield* Store.Store;
  const connections = yield* ConnectionStore.Store;
  const tokens = yield* TokenService.TokenService;
  const random = yield* SecureRandom.SecureRandom;
  // Without a Notifier, such as in tests, sync tells no Devices.
  const notifier = yield* Effect.serviceOption(Notifier.Notifier);

  return Sync.of({
    sync: Effect.fn("issues.sync")(function* ({ userId, connectionId }) {
      // Also proves the Connection belongs to this User.
      yield* connections.find({ userId, id: connectionId });
      const state = yield* store.syncState({ connectionId });
      const now = yield* DateTime.now;

      const fresh = Option.exists(state.lastSyncedAt, (at) =>
        DateTime.isGreaterThan(at, DateTime.subtractDuration(now, FRESH_FOR))
      );

      if (fresh) {
        return { outcome: "skipped", changed: 0, more: false } as const;
      }

      const since = Option.map(state.since, (at) =>
        DateTime.subtractDuration(at, OVERLAP)
      );

      const result = yield* tokens.withFreshToken(
        connectionId,
        ({ provider, connection }) =>
          Effect.gen(function* () {
            const tracked = yield* store.tracked({ connectionId });
            let sources = yield* store.sources({ connectionId });
            let page = Option.none<string>();
            let cursor = state.since;
            let commentCursor = state.since;
            let changed = 0;
            const changes: Store.IssueChange[] = [];

            for (let pages = 0; pages < MAX_PAGES; pages += 1) {
              const pulled = yield* provider.pull(connection, {
                since,
                followed: followedIn(sources),
                tracked,
                page,
              });

              // A team created after connecting: fetch the Sources again.
              if (hasUnknownSource(pulled, sources)) {
                const listed = yield* provider.listSources(connection);
                const withIds = [];

                for (const source of listed) {
                  withIds.push({ ...source, id: yield* random.uuidV4() });
                }

                yield* connections.replaceSources({
                  connectionId,
                  sources: withIds,
                });
                sources = yield* store.sources({ connectionId });
              }

              // The first pull only fills Padukan in; nothing is new yet.
              const markUnread = Option.isSome(state.since);

              const own = yield* store.upsertChanged({
                connectionId,
                identityExternalId: connection.identityExternalId,
                sources,
                issues: pulled.issues,
                markUnread,
              });

              // Mentions bring their Issues into scope but leave the cursor
              // where the page's own Issues put it (ADR 0014).
              const mentions = yield* store.upsertChanged({
                connectionId,
                identityExternalId: connection.identityExternalId,
                sources,
                issues: pulled.mentioned,
                markUnread,
                mentioned: true,
              });

              changed += own.written + mentions.written;
              changes.push(...own.changes, ...mentions.changes);
              cursor = latest(pulled, cursor);
              commentCursor = latestComment(pulled, commentCursor);
              page = pulled.nextPage;

              if (Option.isNone(page)) {
                break;
              }
            }

            const more = Option.isSome(page);

            // Mid-pull, the cursor must stay at `updatedAt` order, so pages
            // left to read aren't skipped.
            if (!more) {
              cursor = Option.match(commentCursor, {
                onNone: () => cursor,
                onSome: (at) =>
                  Option.some(
                    Option.match(cursor, {
                      onNone: () => at,
                      onSome: (current) => DateTime.max(current, at),
                    })
                  ),
              });
            }

            return { changed, changes, cursor, more };
          })
      );

      // After a first pull, the next polls go back for closed Issues. Every
      // open Issue left to read was updated after the cursor, so an earlier
      // cursor skips none.
      const closedFrom = DateTime.subtractDuration(now, CLOSED_WINDOW);

      const cursor = Option.isSome(state.since)
        ? result.cursor
        : Option.some(
            Option.match(result.cursor, {
              onNone: () => closedFrom,
              onSome: (at) => DateTime.min(at, closedFrom),
            })
          );

      yield* store.markSynced({ connectionId, since: cursor });

      // An Issue on two pages, or both mentioned and assigned, tells once.
      const seen = new Set<string>();

      const changes = result.changes.filter((change) => {
        const first = !seen.has(change.issueId);
        seen.add(change.issueId);

        return first;
      });

      yield* Option.match(notifier, {
        onNone: () => Effect.void,
        onSome: (n) => n.notify({ userId, changes }),
      });

      return {
        outcome: "synced",
        changed: result.changed,
        more: result.more,
      } as const;
    }),
  });
});

export const layer = Layer.effect(Sync, make);
