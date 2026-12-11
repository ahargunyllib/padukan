import { ConnectionId, ConnectionNotFound } from "@padukan/domain";
import { LinearFake, ProviderRegistry } from "@padukan/providers";
import type { Provider } from "@padukan/providers";
import {
  Cause,
  DateTime,
  Duration,
  Effect,
  Exit,
  Layer,
  Option,
  Predicate,
  Redacted,
} from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { describe, expect, it } from "vite-plus/test";

import * as Store from "../src/modules/connections/store.ts";
import * as TokenCipher from "../src/modules/connections/token-cipher.ts";
import * as TokenService from "../src/modules/connections/token-service.ts";

// 32 zero bytes, base64. Only for tests.
const testKey = Redacted.make("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=");

const cipherLayer = TokenCipher.layerWithOptions({ key: testKey }).pipe(
  Layer.provide(SecureRandom.layerWebCrypto)
);

const failureTag = <A, E>(exit: Exit.Exit<A, E>): string => {
  if (Exit.isSuccess(exit)) {
    return "success";
  }

  const error = Cause.squash(exit.cause);

  return Predicate.hasProperty(error, "_tag") ? String(error._tag) : "defect";
};

describe("token encryption", () => {
  it("opens what it sealed, only for the same Credential", async () => {
    const exit = await Effect.gen(function* () {
      const cipher = yield* TokenCipher.TokenCipher;

      const sealed = yield* cipher.seal({
        credentialId: "one",
        token: Redacted.make("secret-token"),
      });

      const opened = yield* cipher.open({ credentialId: "one", sealed });

      const elsewhere = yield* Effect.exit(
        cipher.open({ credentialId: "two", sealed })
      );

      return {
        prefix: sealed.split(".")[0],
        hidesToken: !sealed.includes("secret-token"),
        opened: Redacted.value(opened),
        elsewhere: elsewhere._tag,
      };
    }).pipe(Effect.provide(cipherLayer), Effect.runPromiseExit);

    expect(exit).toStrictEqual(
      Exit.succeed({
        prefix: "v1",
        hidesToken: true,
        opened: "secret-token",
        elsewhere: "Failure",
      })
    );
  });
});

const connectionId = ConnectionId.make("0b8f2a4e-1111-4222-8333-444455556666");

const unused = () => Effect.die("not used in this test");

/** A `credential` row in memory, with the same compare-and-swap rule as D1. */
const memoryStore = (initial: Store.CredentialRow) => {
  let row = initial;

  const store: Store.StoreShape = {
    list: unused,
    find: unused,
    findByAccount: unused,
    saveCredential: unused,
    create: unused,
    reconnect: unused,
    dropUnusedCredentials: unused,
    rename: unused,
    remove: unused,
    replaceSources: unused,
    credential: ({ connectionId: id }) =>
      id === row.connectionId
        ? Effect.succeed(row)
        : Effect.fail(ConnectionNotFound.make()),
    withoutCredential: () => Effect.fail(ConnectionNotFound.make()),
    swapTokens: ({ tokenVersion, tokens }) =>
      Effect.sync(() => {
        if (row.tokenVersion !== tokenVersion) {
          return false;
        }

        row = {
          ...row,
          accessTokenEnc: tokens.accessTokenEnc,
          refreshTokenEnc: Option.getOrNull(tokens.refreshTokenEnc),
          tokenExpiresAt: Option.getOrNull(
            Option.map(tokens.tokenExpiresAt, DateTime.formatIso)
          ),
          tokenVersion: row.tokenVersion + 1,
        };

        return true;
      }),
    markNeedsReconnect: () =>
      Effect.sync(() => {
        row = { ...row, status: "needs_reconnect" };
      }),
  };

  return { store, current: () => row };
};

/** Seals a credential row that expires `expiresIn` from now. */
const seededRow = (input: {
  readonly refreshToken: string;
  readonly expiresIn: Duration.Duration;
}) =>
  Effect.gen(function* () {
    const cipher = yield* TokenCipher.TokenCipher;
    const credentialId = "cred-1";
    const now = yield* DateTime.now;

    const row: Store.CredentialRow = {
      credentialId,
      connectionId,
      provider: "linear",
      externalAccountId: "org",
      identityExternalId: "me",
      accessTokenEnc: yield* cipher.seal({
        credentialId,
        token: Redacted.make("fake-access.0.old"),
      }),
      refreshTokenEnc: yield* cipher.seal({
        credentialId,
        token: Redacted.make(input.refreshToken),
      }),
      tokenExpiresAt: DateTime.formatIso(
        DateTime.addDuration(now, input.expiresIn)
      ),
      tokenVersion: 0,
      status: "active",
    };

    return row;
  });

const withTokenService = async <A, E>(
  input: {
    readonly refreshToken: string;
    readonly expiresIn: Duration.Duration;
  },
  body: (
    service: TokenService.TokenServiceShape,
    current: () => Store.CredentialRow,
    refreshes: () => number
  ) => Effect.Effect<A, E, TokenCipher.TokenCipher>
) =>
  await Effect.gen(function* () {
    const row = yield* seededRow(input);
    const memory = memoryStore(row);
    const state = LinearFake.makeState();

    const linear: Provider = yield* LinearFake.make(
      LinearFake.fakeOptions(new URL("http://localhost/callback")),
      state
    );

    const service = yield* TokenService.make.pipe(
      Effect.provideService(Store.Store, Store.Store.of(memory.store)),
      Effect.provideService(
        ProviderRegistry,
        ProviderRegistry.of({ get: () => Effect.succeed(linear) })
      )
    );

    return yield* body(service, memory.current, () => state.tokenRequests);
  }).pipe(
    Effect.provide(Layer.mergeAll(cipherLayer, Digest.layerWebCrypto)),
    Effect.runPromiseExit
  );

describe("TokenService.withFreshToken", () => {
  it("uses the stored token while it has time left", async () => {
    const exit = await withTokenService(
      { refreshToken: "fake-refresh.0.r1", expiresIn: Duration.hours(2) },
      (service, current, refreshes) =>
        Effect.gen(function* () {
          const used = yield* service.withFreshToken(
            connectionId,
            ({ connection }) =>
              Effect.succeed(Redacted.value(connection.accessToken))
          );

          return {
            used,
            version: current().tokenVersion,
            refreshes: refreshes(),
          };
        })
    );

    expect(exit).toStrictEqual(
      Exit.succeed({ used: "fake-access.0.old", version: 0, refreshes: 0 })
    );
  });

  it("refreshes once with compare-and-swap when two requests race", async () => {
    const exit = await withTokenService(
      { refreshToken: "fake-refresh.0.r1", expiresIn: Duration.minutes(1) },
      (service, current) =>
        Effect.gen(function* () {
          const read = service.withFreshToken(connectionId, ({ connection }) =>
            Effect.succeed(Redacted.value(connection.accessToken))
          );

          const [first, second] = yield* Effect.all([read, read], {
            concurrency: 2,
          });

          const cipher = yield* TokenCipher.TokenCipher;

          const stored = yield* cipher.open({
            credentialId: current().credentialId,
            sealed: current().accessTokenEnc,
          });

          return {
            sameToken: first === second,
            usesStored: first === Redacted.value(stored),
            fresh: first !== "fake-access.0.old",
            version: current().tokenVersion,
          };
        })
    );

    expect(exit).toStrictEqual(
      Exit.succeed({
        sameToken: true,
        usesStored: true,
        fresh: true,
        version: 1,
      })
    );
  });

  it("marks the Connection as needing a reconnect when refresh is refused", async () => {
    const exit = await withTokenService(
      {
        refreshToken: "fake-refresh.0.revoked",
        expiresIn: Duration.minutes(1),
      },
      (service, current) =>
        Effect.gen(function* () {
          const result = yield* Effect.exit(
            service.withFreshToken(connectionId, () => Effect.succeed("never"))
          );

          return { result: failureTag(result), status: current().status };
        })
    );

    expect(exit).toStrictEqual(
      Exit.succeed({
        result: "ProviderAuthExpired",
        status: "needs_reconnect",
      })
    );
  });
});
