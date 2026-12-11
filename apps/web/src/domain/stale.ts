import type { Issue } from "@padukan/domain";
import { DateTime, Option } from "effect";

/**
 * Why a stale Issue is stale, in the reader's words: "Same Status since
 * Dec 1". The Worker decides what is stale (ADR 0016); the browser only
 * names the date.
 */
export const staleText = (issue: Pick<Issue, "staleSince">) =>
  Option.map(
    issue.staleSince,
    (since) =>
      `Same Status since ${DateTime.formatLocal(since, { month: "short", day: "numeric" })}`
  );
