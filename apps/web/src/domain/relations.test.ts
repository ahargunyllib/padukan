import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { blockedText, subIssueText } from "./relations.ts";

describe(blockedText, () => {
  it("counts the open Issues that block it", () => {
    expect(blockedText({ blockedBy: 1 })).toStrictEqual(
      Option.some("Blocked by 1 open Issue")
    );
    expect(blockedText({ blockedBy: 3 })).toStrictEqual(
      Option.some("Blocked by 3 open Issues")
    );
  });

  it("says nothing when nothing blocks it", () => {
    expect(blockedText({ blockedBy: 0 })).toStrictEqual(Option.none());
  });
});

describe(subIssueText, () => {
  it("shows how many sub-issues are closed", () => {
    expect(
      subIssueText({ subIssues: Option.some({ closed: 2, total: 5 }) })
    ).toStrictEqual(
      Option.some({ short: "2/5", long: "2 of 5 sub-issues closed" })
    );
  });

  it("says nothing without sub-issues", () => {
    expect(subIssueText({ subIssues: Option.none() })).toStrictEqual(
      Option.none()
    );
  });
});
