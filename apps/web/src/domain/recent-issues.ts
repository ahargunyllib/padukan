import { Issue } from "@padukan/domain";
import { Effect, Option, Schema } from "effect";
import { Command, Component } from "effect/ui";

/** How many recently viewed Issues the palette lists. */
export const RECENT_LIMIT = 8;

const RECENT_KEY = "padukan.recentIssues";

const RecentIssues = Schema.fromJsonString(Schema.Array(Issue));

const decodeRecent = Schema.decodeUnknownOption(RecentIssues);

const encodeRecent = Schema.encodeSync(RecentIssues);

/** `issue` first, then the others without it, at most `RECENT_LIMIT`. */
export const rememberIssue = <A extends { readonly id: string }>(
  recent: readonly A[],
  issue: A
): readonly A[] =>
  [issue, ...recent.filter((other) => other.id !== issue.id)].slice(
    0,
    RECENT_LIMIT
  );

/**
 * The Issues whose details this browser opened last, newest first. Storage
 * can be missing or blocked (a private window, a test), so anything
 * unreadable gives none.
 */
export const loadRecentIssues = (): readonly Issue[] => {
  try {
    const saved = globalThis.localStorage.getItem(RECENT_KEY);

    return saved === null
      ? []
      : Option.getOrElse(decodeRecent(saved), () => []);
  } catch {
    return [];
  }
};

/**
 * Remembers that the User opened this Issue's details, so the palette lists
 * it first next time. It is kept in this browser only, like the Display.
 */
export const RememberIssue = Command.make(
  "web/RememberIssue",
  { args: { issue: Issue } },
  ({ issue }) =>
    Effect.sync(() => {
      try {
        globalThis.localStorage.setItem(
          RECENT_KEY,
          encodeRecent(rememberIssue(loadRecentIssues(), issue))
        );
      } catch {
        // Blocked storage only costs the palette its recent Issues.
      }

      return Component.noop;
    })
);
