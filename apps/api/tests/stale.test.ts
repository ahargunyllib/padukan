import { DateTime, Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { STALE_DAYS } from "../src/modules/issues/store.ts";
import { inProgress, me, pulled, setup, todo } from "./support/issue-store.ts";

/** A time `days` days before now, so the 14-day rule holds on any day. */
const daysAgo = (days: number) =>
  DateTime.subtract(DateTime.nowUnsafe(), { days });

const backlog = {
  externalId: "backlog",
  name: "Backlog",
  category: "backlog",
  position: 1,
} as const;

const staleSince = async (run: ReturnType<typeof setup>["run"]) => {
  const [issue] = await run((store) =>
    store.list({ userId: me, view: "mine", sourceId: Option.none() })
  );

  return Option.map(issue?.staleSince ?? Option.none(), DateTime.formatIso);
};

describe("stale Issues", () => {
  it(`marks a Todo Issue whose Status hasn't changed for ${STALE_DAYS} days`, async () => {
    const { write, run } = setup();
    const old = daysAgo(STALE_DAYS + 6);

    // A new Issue counts from its last update in the Provider.
    await write(pulled({ updatedAt: old }), { markUnread: false });

    await expect(staleSince(run)).resolves.toStrictEqual(
      Option.some(DateTime.formatIso(old))
    );
  });

  it("leaves an Issue updated within the last 14 days alone", async () => {
    const { write, run } = setup();

    await write(pulled({ updatedAt: daysAgo(STALE_DAYS - 1) }), {
      markUnread: false,
    });

    await expect(staleSince(run)).resolves.toStrictEqual(Option.none());
  });

  it("counts again from a Status change that sync sees", async () => {
    const { write, run } = setup();
    await write(pulled({ updatedAt: daysAgo(30) }), { markUnread: false });

    await write(pulled({ status: inProgress, updatedAt: daysAgo(29) }), {
      markUnread: true,
    });

    await expect(staleSince(run)).resolves.toStrictEqual(Option.none());
  });

  it("keeps counting through a change that isn't the Status", async () => {
    const { write, run } = setup();
    const old = daysAgo(30);
    await write(pulled({ updatedAt: old }), { markUnread: false });

    await write(
      pulled({ title: "Retry every webhook", updatedAt: daysAgo(1) }),
      { markUnread: true }
    );

    await expect(staleSince(run)).resolves.toStrictEqual(
      Option.some(DateTime.formatIso(old))
    );
  });

  it("never marks a Backlog Issue", async () => {
    const { write, run } = setup();

    await write(pulled({ status: backlog, updatedAt: daysAgo(30) }), {
      markUnread: false,
    });

    await expect(staleSince(run)).resolves.toStrictEqual(Option.none());
  });

  it("counts an Issue that was there before the migration from the migration", async () => {
    const { write, run, sqlite } = setup();
    await write(pulled({ status: todo, updatedAt: daysAgo(30) }), {
      markUnread: false,
    });

    // What migration 0011 does to the rows it finds.
    sqlite
      .prepare(
        "UPDATE issue SET status_changed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
      )
      .run();

    await expect(staleSince(run)).resolves.toStrictEqual(Option.none());
  });
});
