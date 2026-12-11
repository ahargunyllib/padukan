import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { at, me, pulled, setup } from "./support/issue-store.ts";

const relations = (blockedBy: number, closed: number, total: number) =>
  Option.some({
    blockedBy,
    subIssues: total === 0 ? Option.none() : Option.some({ closed, total }),
  });

/** What My Issues shows about the User's one Issue's relations. */
const shown = async (run: ReturnType<typeof setup>["run"]) => {
  const [issue] = await run((store) =>
    store.list({ userId: me, view: "mine", sourceId: Option.none() })
  );

  return { blockedBy: issue?.blockedBy, subIssues: issue?.subIssues };
};

describe("blocked and sub-issue relations", () => {
  it("stores what blocks an Issue and its sub-issues' progress", async () => {
    const { write, run } = setup();

    await write(pulled({ relations: relations(2, 1, 3) }), {
      markUnread: false,
    });

    await expect(shown(run)).resolves.toStrictEqual({
      blockedBy: 2,
      subIssues: Option.some({ closed: 1, total: 3 }),
    });
  });

  it("keeps them when the Provider didn't read them", async () => {
    const { write, run } = setup();
    await write(pulled({ relations: relations(1, 0, 2) }), {
      markUnread: false,
    });

    await write(pulled({ title: "Retry every webhook", updatedAt: at(5) }), {
      markUnread: true,
    });

    await expect(shown(run)).resolves.toStrictEqual({
      blockedBy: 1,
      subIssues: Option.some({ closed: 0, total: 2 }),
    });
  });

  it("writes a change of relations alone, as a refresh reads it", async () => {
    const { write, run } = setup();
    await write(pulled({ relations: relations(1, 0, 2) }), {
      markUnread: false,
    });

    // A blocker closed and a sub-issue was done; the Issue itself didn't move.
    await expect(
      write(pulled({ relations: relations(0, 2, 2) }), { markUnread: true })
    ).resolves.toBe(1);

    await expect(shown(run)).resolves.toStrictEqual({
      blockedBy: 0,
      subIssues: Option.some({ closed: 2, total: 2 }),
    });
  });

  it("starts with none for an Issue whose relations were never read", async () => {
    const { write, run } = setup();

    await write(pulled(), { markUnread: false });

    await expect(shown(run)).resolves.toStrictEqual({
      blockedBy: 0,
      subIssues: Option.none(),
    });
  });
});
