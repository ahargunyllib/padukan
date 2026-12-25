import * as Cloudflare from "@alchemy.run/cloudflare";
import * as SQL from "@alchemy.run/cloudflare/D1/SQL";
import * as RemovalPolicy from "alchemy/RemovalPolicy";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Etag from "effect/http/Etag";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpPlatform from "effect/http/HttpPlatform";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import * as Str from "effect/String";

import * as Api from "./api";
import * as AccessTokens from "./modules/access-tokens/access-tokens";
import * as Auth from "./modules/auth/auth";
import * as Connections from "./modules/connections/connections";
import * as Providers from "./modules/connections/providers";
import * as DayPlans from "./modules/day-plans/day-plans";
import * as Issues from "./modules/issues/issues";
import * as Mcp from "./modules/mcp/server";
import * as Cron from "./modules/notifications/cron";
import * as Notifications from "./modules/notifications/notifications";
import * as SavedViews from "./modules/saved-views/saved-views";
import { workerPaths } from "./worker-paths";

// Protected: Alchemy refuses a deploy that would replace or delete it. On
// 2026-12-11 another project's deploy, with the same stack name, replaced it.
export const Database = Cloudflare.D1.Database("Database", {
  name: "padukan",
  primaryLocationHint: "apac",
  migrations: "./migrations",
}).pipe(RemovalPolicy.protect());

export default Cloudflare.Worker(
  "Worker",
  {
    main: import.meta.url,
    dev: {
      port: 3100,
    },
    observability: {
      enabled: true,
      logs: {
        enabled: true,
        headSamplingRate: 1,
        persist: true,
        invocationLogs: true,
      },
    },
    compatibility: {
      date: "2026-08-04",
    },
    workersDev: {
      enabled: false,
      previewsEnabled: false,
    },
    domain: {
      name: "padukan.ahargunyllib.dev",
    },
    // The web app, built by `vp run build` in apps/web before deploy and dev.
    // Every path the Worker owns runs it first; any other path that is not
    // a file gets the app's index.html, and the app routes on the client.
    assets: {
      directory: "../web/dist",
      notFoundHandling: "single-page-application",
      runWorkerFirst: [...workerPaths],
    },
  },
  Effect.gen(function* () {
    const d1 = yield* Cloudflare.D1.QueryDatabase(Database);

    const authOptions = yield* Auth.config;
    const connectionsOptions = yield* Connections.config;
    const notificationsOptions = yield* Notifications.config;

    // Everything below the HTTP handlers, shared by `fetch` and the cron.
    const services = Layer.mergeAll(
      Issues.layer,
      DayPlans.layer,
      AccessTokens.layer,
      SavedViews.layer
    ).pipe(
      Layer.provideMerge(Notifications.layerWithOptions(notificationsOptions)),
      Layer.provideMerge(Connections.layerWithOptions(connectionsOptions)),
      Layer.provideMerge(
        Layer.mergeAll(
          HttpPlatform.layer,
          Etag.layer,
          FetchHttpClient.layer,
          SecureRandom.layerWebCrypto,
          Digest.layerWebCrypto
        )
      ),
      // Merged, since sign-in's Store reads D1 too.
      Layer.provideMerge(
        SQL.D1Layer(d1, {
          transformQueryNames: Str.camelToSnake,
          transformResultNames: Str.snakeToCamel,
        })
      )
    );

    // Syncs Connections and tells Devices while no tab is open (ADR 0019).
    yield* Cloudflare.Workers.cron(Cron.SCHEDULE, (controller) =>
      Cron.fire(controller.scheduledTime).pipe(Effect.provide(services))
    );

    return {
      fetch: yield* HttpRouter.toHttpEffect(
        Layer.mergeAll(
          Api.layer,
          Mcp.layer,
          Providers.fakeRoutes(connectionsOptions.providers)
        ).pipe(
          Layer.provide(Auth.layerWithOptions(authOptions)),
          Layer.provide(services)
        )
      ),
    };
  }).pipe(
    Effect.provide([
      Cloudflare.Telemetry({
        enabled: true,
        headSamplingRate: 1,
        persist: true,
      }),
      Cloudflare.D1.QueryDatabaseBinding,
      Cloudflare.Workers.CronEventSourceLive,
    ])
  )
);
