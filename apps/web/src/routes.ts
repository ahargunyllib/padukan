import { ConnectErrorCode, SignInErrorCode } from "@padukan/api";
import { ConnectionId, IssueId, SourceId } from "@padukan/domain";
import { Schema } from "effect";
import { Route } from "effect/ui";

/** One filter in the URL: repeat the key for each value, as `?source=a&source=b`. */
const FilterValues = Schema.optional(Schema.Array(Schema.String));

/** The search and filters every Issues View keeps in its URL. */
const issueSearch = {
  q: Schema.optional(Schema.String),
  read: FilterValues,
  category: FilterValues,
  status: FilterValues,
  priority: FilterValues,
  connection: FilterValues,
  source: FilterValues,
};

// Paths the Worker answers itself (`/auth/*`, `/api/*`, `/health`, `/mcp`,
// `/connections/*/{authorize,install,callback}`) never reach the app. Every other path loads it.
export const AppRoute = Route.union({
  MyIssues: Route.make("/", {
    search: {
      signInError: Schema.optional(SignInErrorCode),
      ...issueSearch,
    },
  }),
  Unassigned: Route.make("/unassigned", { search: issueSearch }),
  Today: Route.make("/today"),
  Snoozed: Route.make("/snoozed", { search: issueSearch }),
  NeedsReply: Route.make("/needs-reply", { search: issueSearch }),
  Sources: Route.make("/sources"),
  Source: Route.make("/sources/:id", {
    params: { id: SourceId },
    search: {
      ...issueSearch,
      /** An Issue to focus with its detail panel open, as the palette's search does. */
      issue: Schema.optional(IssueId),
    },
  }),
  Connections: Route.make("/connections", {
    search: {
      connected: Schema.optional(Schema.String),
      connectError: Schema.optional(ConnectErrorCode),
    },
  }),
  Connection: Route.make("/connections/:id", {
    params: { id: ConnectionId },
  }),
  // The Worker owns `/mcp` itself, for MCP clients.
  AccessTokens: Route.make("/access-tokens"),
  Notifications: Route.make("/notifications"),
  NotFound: Route.make("/*"),
});

export type AppRoute = typeof AppRoute.Type;

/** The My Issues route value, which holds its filters in the search. */
export const MyIssuesRoute = AppRoute.cases.MyIssues;

export type MyIssuesRoute = typeof MyIssuesRoute.Type;

/** The Unassigned route value, with its filters. */
export const UnassignedRoute = AppRoute.cases.Unassigned;

export type UnassignedRoute = typeof UnassignedRoute.Type;

/**
 * A route that lists Issues: My Issues, Unassigned, one Source, Today,
 * Snoozed or Needs reply.
 */
export const IssuesRoute = Schema.Union([
  AppRoute.cases.MyIssues,
  AppRoute.cases.Unassigned,
  AppRoute.cases.Source,
  AppRoute.cases.Today,
  AppRoute.cases.Snoozed,
  AppRoute.cases.NeedsReply,
]);

export type IssuesRoute = typeof IssuesRoute.Type;
