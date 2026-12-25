/// <reference types="node" />
import { readFileSync } from "node:fs";
import path from "node:path";

import { Option, Schema } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { CLOSED_LIMIT } from "../src/modules/issues/store.ts";
import {
  at,
  connectionOf,
  me,
  pulled,
  setup,
  sourceOf,
} from "./support/issue-store.ts";

const done = {
  externalId: "done",
  name: "Done",
  category: "done",
  position: 4,
} as const;

const closedIssue = (n: number, minute: number) =>
  pulled({
    externalId: `issue-${n}`,
    key: `ENG-${n}`,
    status: done,
    updatedAt: at(minute),
  });

/** The keys My Issues lists, with or without its closed Issues. */
const keys = async (run: ReturnType<typeof setup>["run"], closed: boolean) => {
  const issues = await run((store) =>
    store.list({ userId: me, view: "mine", sourceId: Option.none(), closed })
  );

  return issues.map((issue) => issue.key);
};

describe("closed Issues", () => {
  it("lists Done and Canceled only on request, after the open ones, newest first", async () => {
    const { write, run } = setup();
    await write(pulled({ key: "ENG-9", externalId: "issue-9" }), {
      markUnread: false,
    });
    await write(closedIssue(1, 1), { markUnread: false });
    await write(closedIssue(2, 2), { markUnread: false });

    await expect(keys(run, false)).resolves.toStrictEqual(["ENG-9"]);
    await expect(keys(run, true)).resolves.toStrictEqual([
      "ENG-9",
      "ENG-2",
      "ENG-1",
    ]);
  });

  it(`lists at most ${CLOSED_LIMIT} closed Issues, the most recently updated`, async () => {
    const { run } = setup();

    await run((store) =>
      store.upsertChanged({
        connectionId: connectionOf(1),
        identityExternalId: "me",
        sources: new Map([["team", { id: sourceOf(1), followed: false }]]),
        issues: Array.from({ length: CLOSED_LIMIT + 1 }, (_, n) =>
          closedIssue(n, n)
        ),
        markUnread: false,
      })
    );

    const listed = await keys(run, true);

    expect(listed).toHaveLength(CLOSED_LIMIT);
    expect(listed[0]).toBe(`ENG-${CLOSED_LIMIT}`);
    expect(listed).not.toContain("ENG-0");
  });

  it("stores an Issue that comes into scope already Done as read, and tells nobody", async () => {
    const { upsert, run } = setup();

    const { changes } = await upsert(closedIssue(1, 1), { markUnread: true });

    expect(changes).toStrictEqual([]);

    const [issue] = await run((store) =>
      store.list({
        userId: me,
        view: "mine",
        sourceId: Option.none(),
        closed: true,
      })
    );

    expect(issue?.unread).toBeFalsy();
  });

  it("still marks an open Issue that someone moved to Done", async () => {
    const { write, run } = setup();
    await write(pulled(), { markUnread: false });

    await write(pulled({ status: done, updatedAt: at(5) }), {
      markUnread: true,
    });

    const [issue] = await run((store) =>
      store.list({
        userId: me,
        view: "mine",
        sourceId: Option.none(),
        closed: true,
      })
    );

    expect(issue?.unread).toBeTruthy();
  });
});

const DAY_MS = 24 * 60 * 60 * 1000;

const daysAgo = (days: number) =>
  new Date(Date.now() - days * DAY_MS).toISOString();

const Cursor = Schema.fromJsonString(Schema.Struct({ since: Schema.String }));

const cursorOf = (sqlite: ReturnType<typeof setup>["sqlite"], n: number) =>
  String(
    sqlite
      .prepare("SELECT sync_cursor AS cursor FROM connection WHERE id = ?")
      .get(connectionOf(n))?.cursor
  );

describe("migration 0015", () => {
  const migration = readFileSync(
    path.join(import.meta.dirname, "../migrations/0015_closed_issues.sql"),
    "utf-8"
  );

  it("moves a recent cursor back 90 days and keeps an older one", () => {
    const { sqlite } = setup();
    const old = JSON.stringify({ since: daysAgo(200) });

    sqlite
      .prepare("UPDATE connection SET sync_cursor = ? WHERE id = ?")
      .run(JSON.stringify({ since: daysAgo(1) }), connectionOf(1));
    sqlite
      .prepare("UPDATE connection SET sync_cursor = ? WHERE id = ?")
      .run(old, connectionOf(2));

    sqlite.exec(migration);

    const moved = Schema.decodeUnknownSync(Cursor)(cursorOf(sqlite, 1));
    const daysBack = (Date.now() - Date.parse(moved.since)) / DAY_MS;

    expect(Math.round(daysBack)).toBe(90);
    expect(cursorOf(sqlite, 2)).toBe(old);
  });
});
