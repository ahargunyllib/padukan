import { describe, expect, it } from "vite-plus/test";

import {
  at,
  comment,
  connectionOf,
  inProgress,
  me,
  pulled,
  setup,
  someoneElse,
  todo,
} from "./support/issue-store.ts";

describe("unread Issues", () => {
  it("marks nothing on a Connection's first pull", async () => {
    const { write, unread } = setup();

    await write(pulled({ latestComment: comment(0, false) }), {
      markUnread: false,
    });

    await expect(unread()).resolves.toBeFalsy();
  });

  it("marks an Issue that comes into scope after the first pull", async () => {
    const { write, unread } = setup();

    await write(pulled(), { markUnread: true });

    await expect(unread()).resolves.toBeTruthy();
  });

  it("marks a change of Status or assignee that sync sees", async () => {
    const { write, unread, run, idOf } = setup();
    await write(pulled(), { markUnread: false });

    await write(pulled({ status: inProgress, updatedAt: at(5) }), {
      markUnread: true,
    });
    await expect(unread()).resolves.toBeTruthy();

    const id = await idOf();
    await run((store) =>
      store.markRead({ userId: me, ids: [id], unread: false })
    );
    await expect(unread()).resolves.toBeFalsy();
  });

  it("leaves an unchanged Issue read, and writes nothing", async () => {
    const { write, unread } = setup();
    await write(pulled(), { markUnread: false });

    await expect(write(pulled(), { markUnread: true })).resolves.toBe(0);
    await expect(unread()).resolves.toBeFalsy();
  });

  it("marks a new Comment someone else wrote, but not one the Identity wrote", async () => {
    const { write, unread } = setup();
    await write(pulled({ latestComment: comment(0, false) }), {
      markUnread: false,
    });

    // Linear may not move `updatedAt` for a Comment.
    await expect(
      write(pulled({ latestComment: comment(3, true) }), { markUnread: true })
    ).resolves.toBe(1);
    await expect(unread()).resolves.toBeFalsy();

    await write(pulled({ latestComment: comment(4, false) }), {
      markUnread: true,
    });
    await expect(unread()).resolves.toBeTruthy();
  });

  it("keeps the newest Comment it saw when a Provider reads none, or an older one", async () => {
    const { write, unread, sqlite } = setup();
    await write(pulled({ latestComment: comment(5, false) }), {
      markUnread: false,
    });

    await write(pulled({ updatedAt: at(6) }), { markUnread: true });
    await write(
      pulled({ updatedAt: at(7), latestComment: comment(1, false) }),
      {
        markUnread: true,
      }
    );

    await expect(unread()).resolves.toBeFalsy();
    expect(
      sqlite
        .prepare("SELECT last_comment_at, last_comment_mine FROM issue")
        .all()
        .map((row) => ({ ...row }))
    ).toStrictEqual([
      { last_comment_at: "2026-12-10T09:05:00.000Z", last_comment_mine: 0 },
    ]);
  });

  it("leaves read state alone for an Action's own change, and keeps it unread", async () => {
    const { write, unread, run, idOf } = setup();
    await write(pulled(), { markUnread: false });

    // The User's own Status change, written through.
    await write(pulled({ status: inProgress, updatedAt: at(5) }), {
      markUnread: false,
    });
    await expect(unread()).resolves.toBeFalsy();

    const id = await idOf();
    await run((store) =>
      store.markRead({ userId: me, ids: [id], unread: true })
    );
    await write(pulled({ status: todo, updatedAt: at(6) }), {
      markUnread: false,
    });
    await expect(unread()).resolves.toBeTruthy();
  });

  it("records the Identity's Comment from Padukan as seen", async () => {
    const { write, unread, run, sqlite } = setup();
    await write(pulled({ latestComment: comment(0, false) }), {
      markUnread: false,
    });

    await run((store) =>
      store.commented({
        connectionId: connectionOf(1),
        externalId: "issue-1",
        createdAt: at(8),
      })
    );

    // The next pull reads the same Comment back from the Provider.
    await write(pulled({ latestComment: comment(8, true) }), {
      markUnread: true,
    });

    await expect(unread()).resolves.toBeFalsy();
    expect(
      sqlite
        .prepare("SELECT last_comment_at, last_comment_mine FROM issue")
        .all()
        .map((row) => ({ ...row }))
    ).toStrictEqual([
      { last_comment_at: "2026-12-10T09:08:00.000Z", last_comment_mine: 1 },
    ]);
  });

  it("changes only the User's own Issues", async () => {
    const { write, unread, run, idOf } = setup();
    await write(pulled(), { markUnread: true });
    await write(pulled(), { markUnread: true, n: 2 });

    const theirs = await idOf(someoneElse);
    await run((store) =>
      store.markRead({ userId: me, ids: [theirs], unread: false })
    );

    await expect(unread(someoneElse)).resolves.toBeTruthy();
  });
});
