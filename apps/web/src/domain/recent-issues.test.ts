import { describe, expect, it } from "vite-plus/test";

import { RECENT_LIMIT, rememberIssue } from "./recent-issues.ts";

const issue = (n: number) => ({ id: `id-${n}` });

const ids = (issues: readonly { readonly id: string }[]) =>
  issues.map((one) => one.id);

describe(rememberIssue, () => {
  it("puts the Issue first, once", () => {
    expect(ids(rememberIssue([issue(1), issue(2)], issue(2)))).toStrictEqual([
      "id-2",
      "id-1",
    ]);
  });

  it(`keeps the newest ${RECENT_LIMIT}`, () => {
    const many = Array.from({ length: RECENT_LIMIT }, (_, n) => issue(n));

    expect(ids(rememberIssue(many, issue(99)))).toStrictEqual(
      ids([issue(99), ...many.slice(0, RECENT_LIMIT - 1)])
    );
  });
});
