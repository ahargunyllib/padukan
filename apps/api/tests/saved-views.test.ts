/// <reference types="node" />
import type { SaveViewPayload } from "@padukan/api";
import {
  SAVED_VIEW_LIMIT,
  SavedViewName,
  SourceId,
  UserId,
} from "@padukan/domain";
import { Effect, Layer, Option } from "effect";
import { SecureRandom } from "effect/crypto";
import { describe, expect, it } from "vite-plus/test";

import * as SavedViews from "../src/modules/saved-views/store.ts";
import { makeDatabase } from "./support/sqlite-d1.ts";

const me = UserId.make("7d1c3c58-1111-4222-8333-444455556666");
const someoneElse = UserId.make("7d1c3c58-2222-4222-8333-444455556666");

const NOW = "2026-12-11T00:00:00.000Z";

const connectionOf = (n: number) => `00000000-0000-4000-8000-00000000010${n}`;

const sourceOf = (n: number) =>
  SourceId.make(`00000000-0000-4000-8000-00000000020${n}`);

const noFilters = {
  read: [],
  category: [],
  status: [],
  priority: [],
  connection: [],
  source: [],
};

const view = (overrides: Partial<SaveViewPayload> = {}): SaveViewPayload => ({
  name: SavedViewName.make("Urgent"),
  base: "mine",
  sourceId: Option.none(),
  filters: { ...noFilters, priority: ["urgent"] },
  search: "",
  ...overrides,
});

const setup = () => {
  const database = makeDatabase();

  for (const [n, id] of [me, someoneElse].entries()) {
    database.sqlite
      .prepare(
        `INSERT INTO users (id, email, name, google_subject, created_at, updated_at)
         VALUES (?, ?, 'Sam', ?, ?, ?)`
      )
      .run(id, `sam${n}@example.com`, `google-${n}`, NOW, NOW);
    database.sqlite
      .prepare(
        `INSERT INTO connection (id, user_id, provider, external_account_id, label,
           display_name, identity_external_id, identity_name, created_at, updated_at)
         VALUES (?, ?, 'linear', ?, 'Work', 'Work', 'me', 'Sam', ?, ?)`
      )
      .run(connectionOf(n), id, `org-${n}`, NOW, NOW);
    database.sqlite
      .prepare(
        `INSERT INTO source (id, connection_id, external_id, kind, name)
         VALUES (?, ?, 'team', 'team', 'Engineering')`
      )
      .run(sourceOf(n), connectionOf(n));
  }

  const run = async <A, E>(
    use: (store: SavedViews.StoreShape) => Effect.Effect<A, E>
  ) =>
    await SavedViews.Store.use(use).pipe(
      Effect.provide(
        SavedViews.layer.pipe(
          Layer.provide([database.layer, SecureRandom.layerWebCrypto])
        )
      ),
      Effect.runPromise
    );

  return { ...database, run };
};

describe("Saved View store", () => {
  it("saves a View with its Filter and search, and lists only the User's", async () => {
    const { run } = setup();

    await run((store) =>
      store.create({ userId: me, view: view({ search: "  login " }) })
    );
    await run((store) =>
      store.create({
        userId: someoneElse,
        view: view({ name: SavedViewName.make("Theirs") }),
      })
    );

    const mine = await run((store) => store.list({ userId: me }));

    expect(
      mine.map((saved) => [
        saved.name,
        saved.base,
        saved.filters.priority,
        saved.search,
      ])
    ).toStrictEqual([["Urgent", "mine", ["urgent"], "login"]]);
  });

  it("keeps a Source View's Source, and refuses one that isn't the User's", async () => {
    const { run } = setup();

    const saved = await run((store) =>
      store.create({
        userId: me,
        view: view({ base: "source", sourceId: Option.some(sourceOf(0)) }),
      })
    );

    expect(Option.getOrNull(saved.sourceId)).toBe(sourceOf(0));

    const refused = await run((store) =>
      Effect.flip(
        store.create({
          userId: me,
          view: view({ base: "source", sourceId: Option.some(sourceOf(1)) }),
        })
      )
    );

    expect(refused._tag).toBe("SourceNotFound");
  });

  it("drops a Source View's Saved View with its Source", async () => {
    const { run, sqlite } = setup();

    await run((store) =>
      store.create({
        userId: me,
        view: view({ base: "source", sourceId: Option.some(sourceOf(0)) }),
      })
    );
    sqlite.prepare("DELETE FROM source WHERE id = ?").run(sourceOf(0));

    await expect(
      run((store) => store.list({ userId: me }))
    ).resolves.toStrictEqual([]);
  });

  it(`keeps at most ${SAVED_VIEW_LIMIT}`, async () => {
    const { run } = setup();

    await run((store) =>
      Effect.forEach(Array.from({ length: SAVED_VIEW_LIMIT }), () =>
        store.create({ userId: me, view: view() })
      )
    );

    const refused = await run((store) =>
      Effect.flip(store.create({ userId: me, view: view() }))
    );

    expect(refused._tag).toBe("SavedViewsFull");
  });

  it("deletes only the User's own Saved View", async () => {
    const { run } = setup();

    const saved = await run((store) =>
      store.create({ userId: me, view: view() })
    );

    const refused = await run((store) =>
      Effect.flip(store.delete({ userId: someoneElse, id: saved.id }))
    );

    expect(refused._tag).toBe("SavedViewNotFound");

    await run((store) => store.delete({ userId: me, id: saved.id }));

    await expect(
      run((store) => store.list({ userId: me }))
    ).resolves.toStrictEqual([]);
  });
});
