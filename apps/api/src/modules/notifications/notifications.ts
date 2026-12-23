import { Layer } from "effect";

import * as Notifier from "./notifier";
import * as Store from "./store";
import * as WebPush from "./web-push";

export const { config } = WebPush;

/**
 * The Notifier, the Notifications Store and WebPush (ADR 0019). Needs D1,
 * SecureRandom and an HttpClient underneath.
 */
export const layerWithOptions = (options: WebPush.WebPushOptions) =>
  Notifier.layer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(Store.layer, WebPush.layerWithOptions(options))
    )
  );
