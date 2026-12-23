import type { ProviderIssue } from "@padukan/providers";
import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import {
  connectionOf,
  me,
  pulled,
  setup,
  sourceOf,
} from "./support/issue-store.ts";

/** More Issues than D1's 100 bound parameters, as a GitHub page can hold. */
const COUNT = 120;

const done = {
  externalId: "done",
  name: "Done",
  category: "done",
  position: 5,
} as const;

const page = (more: Partial<ProviderIssue> = {}) =>
  Array.from({ length: COUNT }, (_, n) =>
    pulled({ externalId: `issue-${n}`, key: `ENG-${n}`, ...more })
  );

describe("a pull with more Issues than D1 binds in one query", () => {
  it("stores every Issue, then closes the ones closed in the Provider", async () => {
    const { run } = setup();

    const write = async (issues: readonly ProviderIssue[]) =>
      await run((store) =>
        store.upsertChanged({
          connectionId: connectionOf(1),
          identityExternalId: "me",
          sources: new Map([["team", { id: sourceOf(1), followed: false }]]),
          issues,
          markUnread: true,
        })
      );

    const mine = async () =>
      await run((store) =>
        store.list({ userId: me, view: "mine", sourceId: Option.none() })
      );

    await expect(write(page())).resolves.toMatchObject({ written: COUNT });
    await expect(mine()).resolves.toHaveLength(COUNT);

    await expect(write(page({ status: done }))).resolves.toMatchObject({
      written: COUNT,
    });
    await expect(mine()).resolves.toHaveLength(0);
  });
});
