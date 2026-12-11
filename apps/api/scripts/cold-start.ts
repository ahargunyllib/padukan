/**
 * Measures the CPU cost of a cold start in one fresh Node process: building
 * the Worker's Effect Layer graph, the first request and later requests. It
 * mirrors the `fetch` built in `src/worker.ts`, without the Cloudflare
 * bindings: D1 is never opened on these paths.
 *
 * Run it from apps/api: `vpx ./scripts/cold-start.ts`. Set `WARM=1` to
 * send one `/health` first, as `src/worker.ts` does at startup, and `PATHS`
 * to a comma-separated list of paths to request.
 */
import * as SQL from "@alchemy.run/cloudflare/D1/SQL";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Etag from "effect/http/Etag";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpEffect from "effect/http/HttpEffect";
import * as HttpPlatform from "effect/http/HttpPlatform";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import * as Str from "effect/String";

import * as Api from "../src/api";
import * as Auth from "../src/modules/auth/auth";
import * as Connections from "../src/modules/connections/connections";
import * as Providers from "../src/modules/connections/providers";
import * as Issues from "../src/modules/issues/issues";

// apps/api has no Node types, because the Worker runs in workerd. This
// script runs in Node and needs only these two members of `process`.
interface CpuUsage {
  readonly user: number;
  readonly system: number;
}

declare const process: {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cpuUsage: (previous?: CpuUsage) => CpuUsage;
};

const env = {
  USER_ALLOWLIST: "someone@example.com",
  GOOGLE_CLIENT_ID: "client",
  GOOGLE_CLIENT_SECRET: "secret",
  GOOGLE_REDIRECT_URI: "https://padukan.test/auth/google/callback",
  OAUTH_STATE_SIGNING_KEY: "a".repeat(32),
  SESSION_SIGNING_KEY: "b".repeat(32),
  // 32 bytes, base64.
  TOKEN_ENCRYPTION_KEY: btoa("k".repeat(32)),
  LINEAR_PROVIDER: "linear",
  LINEAR_REDIRECT_URI: "https://padukan.test/connections/linear/callback",
  LINEAR_CLIENT_ID: "client",
  LINEAR_CLIENT_SECRET: "secret",
};

interface Phase {
  readonly phase: string;
  readonly wallMs: number;
  readonly cpuMs: number;
}

const results: Phase[] = [];

const time = async <A>(phase: string, run: () => Promise<A>): Promise<A> => {
  const cpu = process.cpuUsage();
  const start = performance.now();
  const value = await run();
  const used = process.cpuUsage(cpu);
  results.push({
    phase,
    wallMs: performance.now() - start,
    cpuMs: (used.user + used.system) / 1000,
  });

  return value;
};

const buildHandler = Effect.gen(function* () {
  const authOptions = yield* Auth.config;
  const connectionsOptions = yield* Connections.config;

  return yield* HttpRouter.toHttpEffect(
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
        SQL.D1Layer(Effect.die("D1 is not opened on these paths"), {
          transformQueryNames: Str.camelToSnake,
          transformResultNames: Str.snakeToCamel,
        })
      ),
      // Alchemy's platform Layer provides these in the Worker.
      Layer.provide([NodeFileSystem.layer, NodePath.layer])
    )
  );
}).pipe(
  Effect.scoped,
  Effect.provideService(
    ConfigProvider.ConfigProvider,
    ConfigProvider.fromUnknown(env)
  ),
  Effect.map((app) => HttpEffect.toWebHandler(app))
);

const handler = await time(
  "build Layer graph",
  async () => await Effect.runPromise(buildHandler)
);

const request = async (path: string) => {
  const response = await handler(new Request(`https://padukan.test${path}`));

  if (response.status >= 500) {
    throw new Error(`${path} returned ${response.status}`);
  }

  return response;
};

// One request at a time, so each phase is timed on its own.
const inOrder = async (paths: readonly string[], prefix: string) => {
  for (const path of paths) {
    // oxlint-disable-next-line no-await-in-loop -- phases must not overlap
    await time(`${prefix} ${path}`, async () => await request(path));
  }
};

const paths = (process.env.PATHS ?? "/health,/auth/session,/api/issues/mine")
  .split(",")
  .filter(Boolean);

if (process.env.WARM === "1") {
  await inOrder(["/health"], "warm-up");
}

await inOrder(paths, "first");

await inOrder(paths, "second");

console.table(
  results.map(({ phase, wallMs, cpuMs }) => ({
    phase,
    "wall ms": wallMs.toFixed(1),
    "cpu ms": cpuMs.toFixed(1),
  }))
);
