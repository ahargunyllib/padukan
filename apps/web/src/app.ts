import { PlanDate } from "@padukan/domain";
import { Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, Head, Router, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";

import { ApiClient } from "./api/api-client.ts";
import { GetSession } from "./api/queries/get-session.ts";
import { SignOut } from "./api/sign-out.ts";
import { Shell } from "./components/shell.ts";
import { Display } from "./domain/issue-view.ts";
import { SignIn } from "./pages/sign-in.ts";
import { AppRoute } from "./routes.ts";

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
});

/**
 * The root: it holds the route and decides between the sign-in page and the
 * signed-in Shell from the Session.
 */
export const AppNoDeps = Html.component({
  name: "App",
  props: Schema.Struct({
    route: AppRoute,
    mod: Schema.Literals(["⌘", "Ctrl"]),
    display: Display,
    today: PlanDate,
  }),
  model: Schema.Struct({ route: AppRoute }),
  message: AppMessage,
  queries: { session: { query: GetSession, args: () => ({}) } },
}).make({
  init: ($) => ({ route: $.props.route }),
  update: {
    ChangedRoute: (_, { route }) => ({ route }),
  },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) =>
      AppMessage.ChangedRoute({ route })
    ),
  ],
  head: () => [
    Head.titleTemplate((title) => `${title} · Padukan`),
    Head.title("My Issues"),
    HtmlHead.lang("en"),
  ],
  view: (h, { route }) =>
    AsyncResult.match(h.queries.session, {
      onInitial: () => h.p.class("loading").children("Loading…"),
      onFailure: (failure) => {
        const error = AsyncResult.error(failure);

        const signedOut = Option.exists(
          error,
          (e) => e._tag === "Unauthorized"
        );

        return signedOut
          ? SignIn(h, {
              returnTo: AppRoute.print(route),
              error:
                route._tag === "MyIssues"
                  ? route.search.signInError
                  : undefined,
            })
          : h.main
              .class("sign-in")
              .children(
                h.div
                  .class("sign-in-card")
                  .children(
                    h.p
                      .class("alert")
                      .attr("role", "alert")
                      .children(
                        "Padukan couldn't reach its server. Check your connection and reload the page."
                      )
                  )
              );
      },
      onSuccess: ({ value }) =>
        Shell(h, {
          props: {
            route,
            user: value.user,
            mod: h.props.mod,
            display: h.props.display,
            today: h.props.today,
          },
        }),
    }),
});

export const App = AppNoDeps.pipe(
  Component.provide(GetSession.layer),
  Component.provide(SignOut.layer),
  Component.provide(ApiClient.layer)
);
