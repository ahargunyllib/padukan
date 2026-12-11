import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { at, comment, me, pulled, setup } from "./support/issue-store.ts";

const theirs = pulled({ assigneeExternalId: Option.some("someone") });

/** The keys Needs reply lists. */
const needsReply = async (context: ReturnType<typeof setup>) => {
  const listed = await context.listed("needsReply");

  return listed.map(([key]) => key);
};

describe("Needs reply", () => {
  it("lists an assigned Issue whose newest Comment someone else wrote", async () => {
    const context = setup();

    await context.write(pulled(), { markUnread: false });
    await expect(needsReply(context)).resolves.toStrictEqual([]);

    await context.write(
      pulled({ updatedAt: at(1), latestComment: comment(1, false) }),
      { markUnread: true }
    );

    await expect(needsReply(context)).resolves.toStrictEqual(["ENG-1"]);
  });

  it("clears once the User's Comment is the newest", async () => {
    const context = setup();

    await context.write(
      pulled({ updatedAt: at(1), latestComment: comment(1, false) }),
      { markUnread: false }
    );
    await context.write(
      pulled({ updatedAt: at(2), latestComment: comment(2, true) }),
      { markUnread: true }
    );

    await expect(needsReply(context)).resolves.toStrictEqual([]);
  });

  it("brings in someone else's Issue that mentions the Identity, and keeps it in scope", async () => {
    const context = setup();

    await context.write(theirs, { markUnread: true, mentioned: true });
    await expect(needsReply(context)).resolves.toStrictEqual(["ENG-1"]);

    // A later pull of it, not as a mention, keeps it.
    await context.write(
      { ...theirs, updatedAt: at(5), latestComment: comment(5, false) },
      { markUnread: true }
    );

    await expect(needsReply(context)).resolves.toStrictEqual(["ENG-1"]);
  });

  it("leaves out someone else's Issue that never mentioned the Identity", async () => {
    const context = setup();

    await context.write(
      { ...theirs, latestComment: comment(1, false) },
      { markUnread: true }
    );

    await expect(needsReply(context)).resolves.toStrictEqual([]);
  });

  it("leaves out a snoozed Issue", async () => {
    const context = setup();

    await context.write(theirs, { markUnread: true, mentioned: true });

    const [issue] = await context.run((store) =>
      store.list({ userId: me, view: "needsReply", sourceId: Option.none() })
    );

    await context.run((store) =>
      store.snooze({
        userId: me,
        ids: issue === undefined ? [] : [issue.id],
        snooze: Option.some({ until: Option.none() }),
      })
    );

    await expect(needsReply(context)).resolves.toStrictEqual([]);
  });

  it("clears once the Issue is Done", async () => {
    const context = setup();

    await context.write(theirs, { markUnread: true, mentioned: true });
    await context.write(
      {
        ...theirs,
        updatedAt: at(9),
        status: {
          externalId: "done",
          name: "Done",
          category: "done",
          position: 5,
        },
      },
      { markUnread: true }
    );

    await expect(needsReply(context)).resolves.toStrictEqual([]);
  });
});
