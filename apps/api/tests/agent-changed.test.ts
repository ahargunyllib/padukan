import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import {
  at,
  inProgress,
  me,
  pulled,
  setup,
  someoneElse,
} from "./support/issue-store.ts";

/** Whether My Issues shows the User's one Issue unread, and why. */
const marks = async (run: ReturnType<typeof setup>["run"], userId = me) => {
  const [issue] = await run((store) =>
    store.list({ userId, view: "mine", sourceId: Option.none() })
  );

  return { unread: issue?.unread, changedByAgent: issue?.changedByAgent };
};

describe("Issues an agent changed", () => {
  it("marks the Issue unread, with the agent's mark", async () => {
    const { write, run, idOf } = setup();
    await write(pulled(), { markUnread: false });
    const id = await idOf();

    await run((store) => store.markAgentChanged({ userId: me, id }));

    await expect(marks(run)).resolves.toStrictEqual({
      unread: true,
      changedByAgent: true,
    });
  });

  it("clears both when the User reads it", async () => {
    const { write, run, idOf } = setup();
    await write(pulled(), { markUnread: false });
    const id = await idOf();
    await run((store) => store.markAgentChanged({ userId: me, id }));

    await run((store) =>
      store.markRead({ userId: me, ids: [id], unread: false })
    );

    await expect(marks(run)).resolves.toStrictEqual({
      unread: false,
      changedByAgent: false,
    });
  });

  it("drops the agent's mark when someone else changes the Issue next", async () => {
    const { write, run, idOf } = setup();
    await write(pulled(), { markUnread: false });
    const id = await idOf();
    await run((store) => store.markAgentChanged({ userId: me, id }));

    await write(pulled({ status: inProgress, updatedAt: at(5) }), {
      markUnread: true,
    });

    await expect(marks(run)).resolves.toStrictEqual({
      unread: true,
      changedByAgent: false,
    });
  });

  it("keeps the mark through a pull that only reads the agent's change back", async () => {
    const { write, run, idOf } = setup();
    await write(pulled(), { markUnread: false });
    const id = await idOf();
    // The agent's Status change, written through, then marked.
    await write(pulled({ status: inProgress, updatedAt: at(5) }), {
      markUnread: false,
    });
    await run((store) => store.markAgentChanged({ userId: me, id }));

    await write(pulled({ status: inProgress, updatedAt: at(5) }), {
      markUnread: true,
    });

    await expect(marks(run)).resolves.toStrictEqual({
      unread: true,
      changedByAgent: true,
    });
  });

  it("leaves another User's Issue alone", async () => {
    const { write, run, idOf } = setup();
    await write(pulled(), { markUnread: false, n: 2 });
    const id = await idOf(someoneElse);

    await run((store) => store.markAgentChanged({ userId: me, id }));

    await expect(marks(run, someoneElse)).resolves.toStrictEqual({
      unread: false,
      changedByAgent: false,
    });
  });
});
