import { Api, CurrentUser } from "@padukan/api";
import { NotificationsUnavailable } from "@padukan/domain";
import { Effect, Option } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import * as Notifier from "../notifier";
import * as Store from "../store";
import * as WebPush from "../web-push";

export const layer = HttpApiBuilder.group(
  Api,
  "notifications",
  Effect.fnUntraced(function* (handlers) {
    const store = yield* Store.Store;
    const notifier = yield* Notifier.Notifier;
    const push = yield* WebPush.WebPush;

    return handlers.handleAll({
      get: Effect.fn("api.notifications.get")(function* () {
        const { user } = yield* CurrentUser;

        return {
          publicKey: push.publicKey,
          settings: yield* store.settings({ userId: user.id }),
          devices: (yield* store.devices({ userId: user.id })).length,
        };
      }),
      setSettings: Effect.fn("api.notifications.setSettings")(function* ({
        payload,
      }) {
        const { user } = yield* CurrentUser;

        return yield* store.setSettings({
          userId: user.id,
          settings: payload,
        });
      }),
      addDevice: Effect.fn("api.notifications.addDevice")(function* ({
        payload,
      }) {
        const { user } = yield* CurrentUser;

        if (Option.isNone(push.publicKey)) {
          return yield* new NotificationsUnavailable();
        }

        return yield* store.addDevice({ userId: user.id, device: payload });
      }),
      removeDevice: Effect.fn("api.notifications.removeDevice")(function* ({
        payload,
      }) {
        const { user } = yield* CurrentUser;

        yield* store.removeDevice({
          userId: user.id,
          endpoint: payload.endpoint,
        });
      }),
      test: Effect.fn("api.notifications.test")(function* () {
        const { user } = yield* CurrentUser;

        return { sent: yield* notifier.test({ userId: user.id }) };
      }),
    });
  })
);
