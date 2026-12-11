import { PlanDate } from "@padukan/domain";
import { Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, Head, Router, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";

import { ApiClient } from "./api/api-client.ts";
import { GetSession } from "./api/queries/get-session.ts";
import { DeleteSavedView } from "./api/saved-views.ts";
import { SignOut } from "./api/sign-out.ts";
import { Shell } from "./components/shell.ts";
import { Display } from "./domain/issue-view.ts";
import { SignIn } from "./pages/sign-in.ts";
import { AppRoute } from "./routes.ts";

type SessionResult = AsyncResult.AsyncResult<
  unknown,
  { readonly _tag: string }
>;

const isSignedOut = (session: SessionResult) =>
  Option.exists(AsyncResult.error(session), (e) => e._tag === "Unauthorized");

/** The title while no page sets one: loading, signing in, or no server. */
const ownTitle = (session: SessionResult) => {
  if (!AsyncResult.isFailure(session)) {
    return "Padukan";
  }

  return isSignedOut(session) ? "Sign in · Padukan" : "Can’t reach Padukan";
};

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
  // Each page names itself; the template adds "· Padukan". The template
  // never applies to this instance's own title, which shows only while no
  // page has set one, such as during sign-in.
  head: ($) => [
    Head.titleTemplate((title) => `${title} · Padukan`),
    Head.title(ownTitle($.queries.session)),
    HtmlHead.lang("en"),
  ],
  view: (h, { route }) =>
    AsyncResult.match(h.queries.session, {
      onInitial: () => h.p.class("loading").children("Loading…"),
      onFailure: (failure) =>
        isSignedOut(failure)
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
                        "Padukan couldn’t reach its server. Check your internet connection and reload the page."
                      )
                  )
              ),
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
  Component.provide(DeleteSavedView.layer),
  Component.provide(ApiClient.layer)
);
