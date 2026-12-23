import "./styles.css";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { Router } from "effect/ui";
import { BrowserHost, BrowserRouter } from "effect/ui/html";

import { App } from "./app.ts";
import {
  loadDisplay,
  markLeavingLinks,
  trackFocusOutsideOverlays,
} from "./domain/browser.ts";
import { localPlanDate } from "./domain/day-plan.ts";
import { registerServiceWorker } from "./domain/push.ts";
import { AppRoute } from "./routes.ts";

const mod = /Mac|iPhone|iPad/u.test(globalThis.navigator.userAgent)
  ? ("⌘" as const)
  : ("Ctrl" as const);

/** Reading `localStorage` throws where storage is blocked. */
const localStorageOrUndefined = (): Storage | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

const Main = Layer.suspend(() =>
  BrowserHost.mount(
    App,
    Effect.map(Router.props(AppRoute), (props) => ({
      ...props,
      mod,
      display: loadDisplay(localStorageOrUndefined()),
      today: localPlanDate(new Date()),
    })),
    globalThis.document.querySelector("#app") ?? globalThis.document.body
  )
).pipe(
  Layer.provide([
    BrowserRouter.layer({ routes: AppRoute }),
    FetchHttpClient.layer,
  ])
);

trackFocusOutsideOverlays(globalThis.document);

markLeavingLinks(globalThis.document);

registerServiceWorker(globalThis.navigator);

Layer.launch(Main).pipe(Effect.runFork);
