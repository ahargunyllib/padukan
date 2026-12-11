import type {
  ConnectionId,
  ConnectionNotFound,
  ProviderError,
} from "@padukan/domain";
import { ProviderAuthExpired } from "@padukan/domain";
import type {
  Provider,
  ProviderConnection,
  TokenSet,
} from "@padukan/providers";
import { ProviderRegistry } from "@padukan/providers";
import {
  Context,
  DateTime,
  Duration,
  Effect,
  Layer,
  Option,
  Redacted,
} from "effect";

import * as Store from "./store";
import * as TokenCipher from "./token-cipher";

/** Refresh when the access token has less than this left. */
export const REFRESH_MARGIN = Duration.minutes(5);

const needsRefresh = (row: Store.CredentialRow) =>
  Effect.map(DateTime.now, (now) => {
    if (row.refreshTokenEnc === null || row.tokenExpiresAt === null) {
      return false;
    }

    return Option.match(DateTime.make(row.tokenExpiresAt), {
      onNone: () => true,
      onSome: (at) =>
        DateTime.isLessThan(at, DateTime.addDuration(now, REFRESH_MARGIN)),
    });
  });

export interface TokenServiceShape {
  /**
   * Runs `use` with a working access token for the Connection, refreshing
   * it first when it is about to expire. When the Provider refuses the
   * Credential, the Connection is marked "needs reconnect". A Connection
   * without a Credential (Native) runs `use` with an empty token.
   */
  readonly withFreshToken: <A, E>(
    connectionId: ConnectionId,
    use: (input: {
      readonly provider: Provider;
      readonly connection: ProviderConnection;
    }) => Effect.Effect<A, E | ProviderError>
  ) => Effect.Effect<A, E | ProviderError | ConnectionNotFound>;
  /** Seals a fresh token set for writing to a `credential` row. */
  readonly seal: (input: {
    readonly credentialId: string;
    readonly tokens: TokenSet;
  }) => Effect.Effect<Store.SealedTokens>;
}

export class TokenService extends Context.Service<
  TokenService,
  TokenServiceShape
>()("@api/connections/token-service") {}

export const make = Effect.gen(function* () {
  const store = yield* Store.Store;
  const cipher = yield* TokenCipher.TokenCipher;
  const registry = yield* ProviderRegistry;

  const seal: TokenServiceShape["seal"] = ({ credentialId, tokens }) =>
    Effect.gen(function* () {
      const accessTokenEnc = yield* cipher.seal({
        credentialId,
        token: tokens.accessToken,
      });

      const refreshTokenEnc = Option.isSome(tokens.refreshToken)
        ? Option.some(
            yield* cipher.seal({
              credentialId,
              token: tokens.refreshToken.value,
            })
          )
        : Option.none<string>();

      return {
        accessTokenEnc,
        refreshTokenEnc,
        tokenExpiresAt: tokens.expiresAt,
      };
    });

  const openAccess = (row: Store.CredentialRow) =>
    cipher.open({ credentialId: row.credentialId, sealed: row.accessTokenEnc });

  const markNeedsReconnect = (row: Store.CredentialRow) =>
    Effect.flatMap(
      store.markNeedsReconnect({ credentialId: row.credentialId }),
      () => Effect.fail(new ProviderAuthExpired())
    );

  /**
   * Refreshes with compare-and-swap. The loser of a race rereads the row and
   * uses the winner's token instead of refreshing again, which would burn
   * the rotated refresh token.
   */
  const refresh = (provider: Provider, row: Store.CredentialRow) =>
    Effect.gen(function* () {
      const refreshToken = yield* cipher.open({
        credentialId: row.credentialId,
        sealed: row.refreshTokenEnc ?? "",
      });

      const refreshed = yield* Effect.exit(provider.refresh({ refreshToken }));

      if (refreshed._tag === "Failure") {
        const latest = yield* store.credential({
          connectionId: row.connectionId,
        });

        if (latest.tokenVersion !== row.tokenVersion) {
          return yield* openAccess(latest);
        }

        return yield* Effect.failCause(refreshed.cause);
      }

      const sealed = yield* seal({
        credentialId: row.credentialId,
        tokens: refreshed.value,
      });

      const won = yield* store.swapTokens({
        credentialId: row.credentialId,
        tokenVersion: row.tokenVersion,
        tokens: sealed,
      });

      if (won) {
        return refreshed.value.accessToken;
      }

      const latest = yield* store.credential({
        connectionId: row.connectionId,
      });

      return yield* openAccess(latest);
    });

  return TokenService.of({
    seal,
    withFreshToken: (connectionId, use) =>
      Effect.gen(function* () {
        const found = yield* store.credential({ connectionId }).pipe(
          Effect.map(Option.some),
          Effect.catchTag("ConnectionNotFound", () => Effect.succeedNone)
        );

        if (Option.isNone(found)) {
          const own = yield* store.withoutCredential({ connectionId });
          const provider = yield* registry.get(own.provider).pipe(Effect.orDie);

          return yield* use({
            provider,
            connection: {
              accessToken: Redacted.make(""),
              externalAccountId: own.externalAccountId,
              identityExternalId: own.identityExternalId,
            },
          });
        }

        const row = found.value;

        if (row.status === "needs_reconnect") {
          return yield* new ProviderAuthExpired();
        }

        const provider = yield* registry.get(row.provider).pipe(Effect.orDie);

        const accessToken = (yield* needsRefresh(row))
          ? yield* refresh(provider, row).pipe(
              Effect.catchTag("ProviderAuthExpired", () =>
                markNeedsReconnect(row)
              )
            )
          : yield* openAccess(row);

        return yield* use({
          provider,
          connection: {
            accessToken,
            externalAccountId: row.externalAccountId,
            identityExternalId: row.identityExternalId,
          },
        }).pipe(
          Effect.catchIf(
            (error): error is ProviderAuthExpired =>
              error instanceof ProviderAuthExpired,
            () => markNeedsReconnect(row)
          )
        );
      }),
  });
});

export const layer = Layer.effect(TokenService, make);
