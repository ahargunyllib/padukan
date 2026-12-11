import * as Cloudflare from "@alchemy.run/cloudflare";
import * as SQL from "@alchemy.run/cloudflare/D1/SQL";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Etag from "effect/http/Etag";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpPlatform from "effect/http/HttpPlatform";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Layer from "effect/Layer";
import * as Str from "effect/String";

import * as Api from "./api";
import * as Auth from "./modules/auth/auth";
import * as Connections from "./modules/connections/connections";
import * as Providers from "./modules/connections/providers";
import * as Issues from "./modules/issues/issues";

export const Database = Cloudflare.D1.Database("Database", {
  name: "padukan",
  primaryLocationHint: "apac",
  migrations: "./migrations",
});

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
      runWorkerFirst: [
        "/health",
        "/auth/*",
        "/api/*",
        "/connections/*/authorize",
        "/connections/*/callback",
      ],
    },
  },
  Effect.gen(function* () {
    const d1 = yield* Cloudflare.D1.QueryDatabase(Database);

    const authOptions = yield* Auth.config;
    const connectionsOptions = yield* Connections.config;

    const fetch = yield* HttpRouter.toHttpEffect(
      Layer.mergeAll(
        Api.layer,
        Providers.fakeRoutes(connectionsOptions.providers)
      ).pipe(
        Layer.provide(Auth.layerWithOptions(authOptions)),
        Layer.provide(Issues.layer),
        Layer.provide(Connections.layerWithOptions(connectionsOptions)),
        Layer.provide([
          HttpPlatform.layer,
          Etag.layer,
          FetchHttpClient.layer,
          SecureRandom.layerWebCrypto,
          Digest.layerWebCrypto,
        ]),
        Layer.provide(
          SQL.D1Layer(d1, {
            transformQueryNames: Str.camelToSnake,
            transformResultNames: Str.snakeToCamel,
          })
        )
      )
    );

    // Serve one `/health` during init, so V8 compiles the router and
    // response path before the first real request. Init runs at isolate
    // startup only once Alchemy's `prewarm: true` ships (alchemy#4174);
    // until then it runs in the first event, which pays for both.
    // Its result is dropped: a failure here must not stop the Worker.
    yield* fetch.pipe(
      Effect.provideService(
        HttpServerRequest.HttpServerRequest,
        HttpServerRequest.fromWeb(new Request("https://warm-up.invalid/health"))
      ),
      Effect.scoped,
      Effect.exit
    );

    return { fetch };
  }).pipe(
    Effect.provide([
      Cloudflare.Telemetry({
        enabled: true,
        headSamplingRate: 1,
        persist: true,
      }),
      Cloudflare.D1.QueryDatabaseBinding,
    ])
  )
);
