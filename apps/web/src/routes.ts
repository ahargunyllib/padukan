import { ConnectErrorCode, SignInErrorCode } from "@padukan/api";
import { Schema } from "effect";
import { Route } from "effect/ui";

// Paths the Worker answers itself (`/auth/*`, `/api/*`, `/health`, the
// Connection OAuth callbacks) never reach the app. Every other path loads it.
export const AppRoute = Route.union({
  MyIssues: Route.make("/", {
    search: { signInError: Schema.optional(SignInErrorCode) },
  }),
  Connections: Route.make("/connections", {
    search: {
      connected: Schema.optional(Schema.String),
      connectError: Schema.optional(ConnectErrorCode),
    },
  }),
  NotFound: Route.make("/*"),
});

export type AppRoute = typeof AppRoute.Type;
