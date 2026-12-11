import { D1Client } from "@effect/sql-d1";
import type { SaveViewPayload } from "@padukan/api";
import type { SavedViewId, UserId } from "@padukan/domain";
import {
  SAVED_VIEW_LIMIT,
  SavedView,
  SavedViewFilters,
  SavedViewId as SavedViewIdSchema,
  SavedViewNotFound,
  SavedViewsFull,
  SourceNotFound,
} from "@padukan/domain";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";
import { SecureRandom } from "effect/crypto";

import { persistenceDefect } from "../issues/store.ts";

export interface StoreShape {
  /** The User's Saved Views, oldest first, as the sidebar lists them. */
  readonly list: (input: {
    readonly userId: UserId;
  }) => Effect.Effect<readonly SavedView[]>;
  /**
   * Saves a View under a name. Fails with SourceNotFound when a Source
   * View's Source isn't the User's, and with SavedViewsFull past the limit.
   */
  readonly create: (input: {
    readonly userId: UserId;
    readonly view: SaveViewPayload;
  }) => Effect.Effect<SavedView, SourceNotFound | SavedViewsFull>;
  /** Fails with SavedViewNotFound if the Saved View isn't the User's. */
  readonly delete: (input: {
    readonly userId: UserId;
    readonly id: SavedViewId;
  }) => Effect.Effect<void, SavedViewNotFound>;
}

export class Store extends Context.Service<Store, StoreShape>()(
  "@api/saved-views/store"
) {}

/** A Saved View as D1 holds it: its Filter as JSON. */
const SavedViewRow = Schema.Struct({
  ...SavedView.fields,
  filters: Schema.fromJsonString(SavedViewFilters),
});

export const make = Effect.gen(function* () {
  const d1 = yield* D1Client.D1Client;
  const random = yield* SecureRandom.SecureRandom;
  const decodeRows = Schema.decodeUnknownEffect(Schema.Array(SavedViewRow));

  const encodeFilters = Schema.encodeSync(
    Schema.fromJsonString(SavedViewFilters)
  );

  const list: StoreShape["list"] = ({ userId }) =>
    d1`SELECT id, name, base, source_id, filters, search FROM saved_view
        WHERE user_id = ${userId}
        ORDER BY created_at, name`.pipe(
      Effect.flatMap(decodeRows),
      Effect.catchTags({
        SqlError: persistenceDefect("savedViews.store.list"),
        SchemaError: persistenceDefect("savedViews.store.list"),
      })
    );

  return Store.of({
    list,
    create: ({ userId, view }) =>
      Effect.gen(function* () {
        const [count] = yield* d1<{ n: number }>`SELECT COUNT(*) AS n
            FROM saved_view WHERE user_id = ${userId}`;

        if ((count?.n ?? 0) >= SAVED_VIEW_LIMIT) {
          return yield* new SavedViewsFull({ limit: SAVED_VIEW_LIMIT });
        }

        // Only a Source View names a Source, and it must be the User's.
        const sourceId = view.base === "source" ? view.sourceId : Option.none();

        if (view.base === "source") {
          const owned = Option.isNone(sourceId)
            ? []
            : yield* d1<{ id: string }>`SELECT s.id FROM source s
                JOIN connection c ON c.id = s.connection_id
                WHERE s.id = ${sourceId.value} AND c.user_id = ${userId}`;

          if (owned.length === 0) {
            return yield* new SourceNotFound();
          }
        }

        const saved: SavedView = {
          id: SavedViewIdSchema.make(yield* random.uuidV4()),
          name: view.name,
          base: view.base,
          sourceId,
          filters: view.filters,
          search: view.search.trim(),
        };

        yield* d1`INSERT INTO saved_view ${d1.insert({
          id: saved.id,
          userId,
          name: saved.name,
          base: saved.base,
          sourceId: Option.getOrNull(saved.sourceId),
          filters: encodeFilters(saved.filters),
          search: saved.search,
          createdAt: DateTime.formatIso(yield* DateTime.now),
        })}`;

        return saved;
      }).pipe(
        Effect.catchTag(
          "SqlError",
          persistenceDefect("savedViews.store.create")
        )
      ),
    delete: ({ userId, id }) =>
      d1<{ id: string }>`DELETE FROM saved_view
          WHERE id = ${id} AND user_id = ${userId}
          RETURNING id`.pipe(
        Effect.catchTag(
          "SqlError",
          persistenceDefect("savedViews.store.delete")
        ),
        Effect.flatMap((deleted) =>
          deleted.length === 0
            ? Effect.fail(new SavedViewNotFound())
            : Effect.void
        )
      ),
  });
});

export const layer = Layer.effect(Store, make);
