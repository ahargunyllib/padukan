import type { Issue } from "@padukan/domain";
import { Option } from "effect";

/** "Blocked by 2 open Issues", or nothing when no open Issue blocks it (ADR 0018). */
export const blockedText = (issue: Pick<Issue, "blockedBy">) =>
  issue.blockedBy > 0
    ? Option.some(
        `Blocked by ${issue.blockedBy} open ${issue.blockedBy === 1 ? "Issue" : "Issues"}`
      )
    : Option.none();

/**
 * An Issue's sub-issue progress, short for a row ("2/5") and in words for
 * a screen reader and the panel ("2 of 5 sub-issues closed").
 */
export const subIssueText = (issue: Pick<Issue, "subIssues">) =>
  Option.map(issue.subIssues, ({ closed, total }) => ({
    short: `${closed}/${total}`,
    long: `${closed} of ${total} ${total === 1 ? "sub-issue" : "sub-issues"} closed`,
  }));
