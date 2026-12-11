import { ConnectErrorCode, SignInErrorCode } from "@padukan/api";
import { ConnectionId } from "@padukan/domain";
import { Schema } from "effect";
import { Route } from "effect/ui";

/** One filter in the URL: repeat the key for each value, as `?source=a&source=b`. */
const FilterValues = Schema.optional(Schema.Array(Schema.String));

// Paths the Worker answers itself (`/auth/*`, `/api/*`, `/health`, the
// Connection OAuth callbacks) never reach the app. Every other path loads it.
export const AppRoute = Route.union({
  MyIssues: Route.make("/", {
    search: {
      signInError: Schema.optional(SignInErrorCode),
      q: Schema.optional(Schema.String),
      category: FilterValues,
      status: FilterValues,
      priority: FilterValues,
      connection: FilterValues,
      source: FilterValues,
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
  NotFound: Route.make("/*"),
});

export type AppRoute = typeof AppRoute.Type;

/** The My Issues route value, which holds its filters in the search. */
export const MyIssuesRoute = AppRoute.cases.MyIssues;

export type MyIssuesRoute = typeof MyIssuesRoute.Type;
