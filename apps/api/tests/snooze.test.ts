import type { Snooze } from "@padukan/domain";
import { DateTime, Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import {
  at,
  comment,
  inProgress,
  me,
  pulled,
  setup,
  someoneElse,
} from "./support/issue-store.ts";

const NEXT_YEAR = "2099-01-01T00:00:00.000Z";

const until = (iso: string) =>
  Option.some({ until: Option.some(DateTime.makeUnsafe(iso)) });

const untilItChanges = Option.some({ until: Option.none() });

/** A pulled Issue, stored the way a Connection's first pull stores it. */
const seeded = async () => {
  const context = setup();
  await context.write(pulled(), { markUnread: false });
  const id = await context.idOf();

  const snooze = async (value: Option.Option<Snooze>, userId = me) => {
    await context.run((store) =>
      store.snooze({ userId, ids: [id], snooze: value })
    );
  };

  return { ...context, id, snooze };
};

describe("snoozed Issues", () => {
  it("leave My Issues until their date, and Snoozed lists them", async () => {
    const { snooze, listed } = await seeded();

    await snooze(until(NEXT_YEAR));

    await expect(listed("mine")).resolves.toStrictEqual([]);
    await expect(listed("snoozed")).resolves.toStrictEqual([
      ["ENG-1", NEXT_YEAR],
    ]);
  });

  it("come back unread once their date has passed", async () => {
    const { snooze, listed, unread } = await seeded();

    await snooze(until("2020-01-01T00:00:00.000Z"));

    await expect(listed("mine")).resolves.toStrictEqual([["ENG-1", null]]);
    await expect(listed("snoozed")).resolves.toStrictEqual([]);
    await expect(unread()).resolves.toBeTruthy();
  });

  it("stay read once the User reads them after their date", async () => {
    const { snooze, unread, run, id } = await seeded();

    await snooze(until("2020-01-01T00:00:00.000Z"));
    await run((store) =>
      store.markRead({ userId: me, ids: [id], unread: false })
    );

    await expect(unread()).resolves.toBeFalsy();
  });

  it("stay snoozed when read before their date", async () => {
    const { snooze, listed, run, id } = await seeded();

    await snooze(until(NEXT_YEAR));
    await run((store) =>
      store.markRead({ userId: me, ids: [id], unread: false })
    );

    await expect(listed("snoozed")).resolves.toStrictEqual([
      ["ENG-1", NEXT_YEAR],
    ]);
  });

  it("stay hidden through a pull that changes nothing and through the User's own Actions and Comments", async () => {
    const { snooze, listed, write } = await seeded();

    await snooze(untilItChanges);
    await write(pulled(), { markUnread: true });
    await write(pulled({ status: inProgress, updatedAt: at(1) }), {
      markUnread: false,
    });
    await write(
      pulled({
        status: inProgress,
        updatedAt: at(2),
        latestComment: comment(2, true),
      }),
      { markUnread: true }
    );

    await expect(listed("snoozed")).resolves.toStrictEqual([
      ["ENG-1", "until it changes"],
    ]);
  });

  it("come back unread, even before their date, when someone else changes them", async () => {
    const { snooze, listed, write, unread } = await seeded();

    await snooze(until(NEXT_YEAR));
    await write(
      pulled({ updatedAt: at(3), latestComment: comment(3, false) }),
      { markUnread: true }
    );

    await expect(listed("mine")).resolves.toStrictEqual([["ENG-1", null]]);
    await expect(unread()).resolves.toBeTruthy();
  });

  it("come back read when unsnoozed", async () => {
    const { snooze, listed, unread } = await seeded();

    await snooze(until(NEXT_YEAR));
    await snooze(Option.none());

    await expect(listed("mine")).resolves.toStrictEqual([["ENG-1", null]]);
    await expect(unread()).resolves.toBeFalsy();
  });

  it("can't be snoozed by another User", async () => {
    const { snooze, listed } = await seeded();

    await snooze(untilItChanges, someoneElse);

    await expect(listed("mine")).resolves.toStrictEqual([["ENG-1", null]]);
  });
});
