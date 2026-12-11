import { ConnectErrorCode } from "@padukan/api";
import type { ProviderError, ProviderId, UserId } from "@padukan/domain";
import { ConnectionId, ConnectionLabel } from "@padukan/domain";
import { ProviderRegistry } from "@padukan/providers";
import { Context, Effect, Layer, Option, Redacted, Schema } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { Base64Url } from "effect/encoding";

import * as OAuthState from "../auth/oauth-state";
import * as Store from "./store";
import * as TokenService from "./token-service";

/** Connecting failed in a way the User can see and retry. */
export class ConnectFailed extends Schema.TaggedError<ConnectFailed>()(
  "ConnectFailed",
  { code: ConnectErrorCode }
) {}

/**
 * The grant reaches no account yet. The User installs the Provider's app on
 * one first, at `url`; the app then sends them back to connect.
 */
export class NeedsInstall extends Schema.TaggedError<NeedsInstall>()(
  "NeedsInstall",
  { url: Schema.String }
) {}

export interface ConnectShape {
  /**
   * Where the User installs the Provider's app on another account, if the
   * Provider has that step. Installing comes back to connect.
   */
  readonly installUrl: (input: {
    readonly provider: ProviderId;
  }) => Effect.Effect<Option.Option<URL>>;
  readonly start: (input: { readonly provider: ProviderId }) => Effect.Effect<{
    readonly authorizationUrl: URL;
    readonly connectStateCookie: string;
  }>;
  /** Saves the Connection (or reconnects it) with its Identity and Sources. */
  readonly finish: (input: {
    readonly userId: UserId;
    readonly provider: ProviderId;
    readonly code?: string;
    readonly state?: string;
    readonly error?: string;
    readonly connectStateCookie?: Redacted.Redacted;
  }) => Effect.Effect<
    { readonly connectionId: ConnectionId },
    ConnectFailed | NeedsInstall
  >;
}

export class Connect extends Context.Service<Connect, ConnectShape>()(
  "@api/connections/connect"
) {}

const failWith = (code: ConnectErrorCode) =>
  Effect.fail(new ConnectFailed({ code }));

const codeFor = (error: ProviderError): ConnectErrorCode =>
  error._tag === "ProviderAuthExpired"
    ? "invalid_code"
    : "provider_unavailable";

/** A label is at most 40 characters. The User can rename it later. */
const labelFrom = (displayName: string) =>
  Schema.decodeOption(ConnectionLabel)(displayName.trim().slice(0, 40)).pipe(
    Option.getOrElse(() => ConnectionLabel.make("Workspace"))
  );

export const make = Effect.gen(function* () {
  const registry = yield* ProviderRegistry;
  const oauthState = yield* OAuthState.OAuthState;
  const store = yield* Store.Store;
  const tokens = yield* TokenService.TokenService;
  const random = yield* SecureRandom.SecureRandom;
  const digest = yield* Digest.Digest;

  const randomToken = Effect.map(random.randomBytes(32), Base64Url.encode);
  const uuid = random.uuidV4();

  const challengeOf = (verifier: string) =>
    Effect.map(
      digest.digest(Digest.sha256, new TextEncoder().encode(verifier)),
      Base64Url.encode
    );

  return Connect.of({
    installUrl: Effect.fn("connect.installUrl")(function* ({ provider }) {
      return (yield* registry.get(provider).pipe(Effect.orDie)).installUrl;
    }),

    start: Effect.fn("connect.start")(function* ({ provider: providerId }) {
      const provider = yield* registry.get(providerId).pipe(Effect.orDie);
      const state = yield* randomToken;
      const verifier = yield* randomToken;
      const challenge = yield* challengeOf(verifier);

      const authorizationUrl = yield* provider.authorizeUrl({
        state,
        pkce: { verifier: Redacted.make(verifier), challenge },
      });

      const { sealedState } = yield* oauthState.sign({
        payload: {
          state,
          codeVerifier: verifier,
          nonce: providerId,
          returnTo: "/connections",
        },
      });

      return { authorizationUrl, connectStateCookie: sealedState };
    }),

    finish: Effect.fn("connect.finish")(function* (input) {
      if (input.error !== undefined) {
        return yield* failWith("access_denied");
      }

      if (
        input.code === undefined ||
        input.state === undefined ||
        input.connectStateCookie === undefined
      ) {
        return yield* failWith("state_mismatch");
      }

      const { payload } = yield* oauthState
        .verify({ raw: input.connectStateCookie })
        .pipe(
          Effect.catchTag("InvalidOAuthState", () => failWith("state_mismatch"))
        );

      if (payload.state !== input.state || payload.nonce !== input.provider) {
        return yield* failWith("state_mismatch");
      }

      const provider = yield* registry.get(input.provider).pipe(Effect.orDie);

      const pkce = {
        verifier: Redacted.make(payload.codeVerifier),
        challenge: yield* challengeOf(payload.codeVerifier),
      };

      const granted = yield* provider
        .exchangeCode({ code: input.code, pkce })
        .pipe(Effect.catch((error) => failWith(codeFor(error))));

      const [identity, drafts] = yield* Effect.all([
        provider.identity(granted),
        provider.discover(granted),
      ]).pipe(Effect.catch((error) => failWith(codeFor(error))));

      // Linear: one grant, one workspace. GitHub: one grant, every
      // installation the User can reach. Each account is a Connection, and
      // they all share one Credential.
      const [first, ...rest] = yield* Effect.forEach(drafts, (draft) =>
        Effect.map(
          store.findByAccount({
            userId: input.userId,
            provider: input.provider,
            externalAccountId: draft.externalAccountId,
          }),
          (found) => ({ draft, found })
        )
      );

      if (first === undefined) {
        return yield* Option.match(provider.installUrl, {
          onNone: () => failWith("no_account"),
          onSome: (url) => Effect.fail(new NeedsInstall({ url: url.href })),
        });
      }

      const credentialId = yield* Option.match(
        Option.firstSomeOf([first, ...rest].map(({ found }) => found)),
        {
          onNone: () => uuid,
          onSome: (found) => Effect.succeed(found.credentialId),
        }
      );

      yield* store.saveCredential({
        userId: input.userId,
        credentialId,
        provider: input.provider,
        tokens: yield* tokens.seal({ credentialId, tokens: granted }),
      });

      const save = Effect.fnUntraced(function* ({
        draft,
        found,
      }: (typeof rest)[number]) {
        const connectionId = Option.isSome(found)
          ? found.value.id
          : ConnectionId.make(yield* uuid);

        yield* Option.isSome(found)
          ? store.reconnect({
              id: connectionId,
              credentialId,
              displayName: draft.displayName,
              identity,
            })
          : store.create({
              userId: input.userId,
              id: connectionId,
              credentialId,
              provider: input.provider,
              externalAccountId: draft.externalAccountId,
              label: labelFrom(draft.displayName),
              displayName: draft.displayName,
              identity,
            });

        // Sources are best effort here; sync fetches them again later.
        const sources = yield* provider
          .listSources({
            accessToken: granted.accessToken,
            externalAccountId: draft.externalAccountId,
            identityExternalId: identity.externalId,
          })
          .pipe(Effect.orElseSucceed(() => []));

        const withIds = [];

        for (const source of sources) {
          withIds.push({ ...source, id: yield* uuid });
        }

        yield* store.replaceSources({ connectionId, sources: withIds });

        return connectionId;
      });

      const connectionId = yield* save(first);
      yield* Effect.forEach(rest, save, { discard: true });

      // A Connection that moved to this Credential may have left one unused.
      yield* store.dropUnusedCredentials({ userId: input.userId });

      return { connectionId };
    }),
  });
});

export const layer = Layer.effect(Connect, make);
