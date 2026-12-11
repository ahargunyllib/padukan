import "./styles.css";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { Router } from "effect/ui";
import { BrowserHost, BrowserRouter } from "effect/ui/html";

import { App } from "./app.ts";
import { trackFocusOutsideOverlays } from "./domain/browser.ts";
import { AppRoute } from "./routes.ts";

const mod = /Mac|iPhone|iPad/u.test(globalThis.navigator.userAgent)
  ? ("⌘" as const)
  : ("Ctrl" as const);

const Main = Layer.suspend(() =>
  BrowserHost.mount(
    App,
    Effect.map(Router.props(AppRoute), (props) => ({ ...props, mod })),
    globalThis.document.querySelector("#app") ?? globalThis.document.body
  )
).pipe(
  Layer.provide([
    BrowserRouter.layer({ routes: AppRoute }),
    FetchHttpClient.layer,
  ])
);

trackFocusOutsideOverlays(globalThis.document);

Layer.launch(Main).pipe(Effect.runFork);
