import { UserId } from "@padukan/domain";
import type { ConnectionId } from "@padukan/domain";
import { GitHubFake, ProviderRegistry } from "@padukan/providers";
import { Duration, Effect, Exit, Layer, Option, Redacted } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { describe, expect, it } from "vite-plus/test";

import * as OAuthState from "../src/modules/auth/oauth-state.ts";
import * as Connect from "../src/modules/connections/connect.ts";
import * as Store from "../src/modules/connections/store.ts";
import * as TokenCipher from "../src/modules/connections/token-cipher.ts";
import * as TokenService from "../src/modules/connections/token-service.ts";

const userId = UserId.make("7d1c3c58-1111-4222-8333-444455556666");

const redirectUri = new URL(
  "http://localhost:3100/connections/github/callback"
);

const unused = () => Effect.die("not used in this test");

interface Row {
  readonly id: ConnectionId;
  readonly credentialId: string;
  readonly externalAccountId: string;
  readonly label: string;
  readonly sources: number;
}

/** Connections and Credentials in memory, enough for `Connect.finish`. */
const memoryStore = () => {
  const connections = new Map<ConnectionId, Row>();
  const credentials = new Map<string, number>();

  const store: Store.StoreShape = {
    list: unused,
    find: unused,
    rename: unused,
    remove: unused,
    credential: unused,
    swapTokens: unused,
    markNeedsReconnect: unused,
    findByAccount: ({ externalAccountId }) =>
      Effect.sync(() =>
        Option.fromUndefinedOr(
          [...connections.values()].find(
            (row) => row.externalAccountId === externalAccountId
          )
        )
      ),
    saveCredential: ({ credentialId }) =>
      Effect.sync(() => {
        const version = credentials.get(credentialId);
        credentials.set(credentialId, version === undefined ? 0 : version + 1);
      }),
    create: (input) =>
      Effect.sync(() => {
        connections.set(input.id, {
          id: input.id,
          credentialId: input.credentialId,
          externalAccountId: input.externalAccountId,
          label: input.label,
          sources: 0,
        });
      }),
    reconnect: ({ id, credentialId }) =>
      Effect.sync(() => {
        const row = connections.get(id);

        if (row !== undefined) {
          connections.set(id, { ...row, credentialId });
        }
      }),
    dropUnusedCredentials: () =>
      Effect.sync(() => {
        for (const credentialId of credentials.keys()) {
          if (
            ![...connections.values()].some(
              (row) => row.credentialId === credentialId
            )
          ) {
            credentials.delete(credentialId);
          }
        }
      }),
    replaceSources: ({ connectionId, sources }) =>
      Effect.sync(() => {
        const row = connections.get(connectionId);

        if (row !== undefined) {
          connections.set(connectionId, { ...row, sources: sources.length });
        }
      }),
  };

  return { store, connections, credentials };
};

/** Starts connecting, walks the fake consent screen and finishes. */
const connectOnce = Effect.gen(function* () {
  const connect = yield* Connect.Connect;
  const started = yield* connect.start({ provider: "github" });
  const html = GitHubFake.consentPage(started.authorizationUrl.searchParams);
  const [link] = [...html.matchAll(/href="(?<href>[^"]+)"/gu)];

  const back = new URL((link?.groups?.href ?? "").replaceAll("&amp;", "&"));

  return yield* connect.finish({
    userId,
    provider: "github",
    code: back.searchParams.get("code") ?? "",
    state: back.searchParams.get("state") ?? "",
    connectStateCookie: Redacted.make(started.connectStateCookie),
  });
});

describe("Connect.finish", () => {
  it("makes one Connection per GitHub account, sharing one Credential", async () => {
    const memory = memoryStore();

    const exit = await Effect.gen(function* () {
      const github = yield* GitHubFake.make(
        GitHubFake.fakeOptions(redirectUri),
        GitHubFake.makeState()
      );

      const registry = Layer.succeed(
        ProviderRegistry,
        ProviderRegistry.of({ get: () => Effect.succeed(github) })
      );

      const base = Layer.mergeAll(
        Layer.succeed(Store.Store, Store.Store.of(memory.store)),
        registry,
        TokenCipher.layerWithOptions({
          // 32 zero bytes, base64. Only for tests.
          key: Redacted.make("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="),
        }),
        OAuthState.layerWithOptions({
          signingKey: Redacted.make("state-key"),
          ttl: Duration.minutes(10),
        })
      );

      const layer = Connect.layer.pipe(
        Layer.provide(TokenService.layer),
        Layer.provide(base)
      );

      return yield* Effect.gen(function* () {
        const first = yield* connectOnce;
        const afterFirst = [...memory.connections.values()];
        const second = yield* connectOnce;

        return {
          sameHighlight: first.connectionId === second.connectionId,
          labels: afterFirst.map((row) => row.label),
          sources: afterFirst.map((row) => row.sources),
          credentials: [...memory.credentials.values()],
          oneCredential:
            new Set(
              [...memory.connections.values()].map((row) => row.credentialId)
            ).size === 1,
          connections: memory.connections.size,
        };
      }).pipe(Effect.provide(layer));
    }).pipe(
      Effect.provide(
        Layer.mergeAll(SecureRandom.layerWebCrypto, Digest.layerWebCrypto)
      ),
      Effect.runPromiseExit
    );

    expect(exit).toStrictEqual(
      Exit.succeed({
        sameHighlight: true,
        labels: ["sam-rivera", "northwind-labs"],
        sources: [2, 2],
        // Connecting again writes new tokens to the same Credential.
        credentials: [1],
        oneCredential: true,
        connections: 2,
      })
    );
  });
});
