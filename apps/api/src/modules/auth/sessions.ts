import type { User, UserId } from "@padukan/domain";
import {
  InvalidSession,
  Session,
  SessionId,
  SessionNotFound,
  SessionToken,
} from "@padukan/domain";
import {
  Config,
  Context,
  DateTime,
  Duration,
  Effect,
  Layer,
  Redacted,
} from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { Base64Url, Hex } from "effect/encoding";

import * as Store from "./store";

export interface SessionsShape {
  readonly create: (input: { readonly userId: UserId }) => Effect.Effect<{
    readonly sessionToken: SessionToken;
    readonly expiresAt: DateTime.DateTime;
  }>;
  readonly verify: (input: { readonly token: SessionToken }) => Effect.Effect<
    {
      readonly user: User;
      readonly session: Session;
    },
    InvalidSession | SessionNotFound
  >;
  readonly revoke: (input: {
    readonly sessionId: SessionId;
  }) => Effect.Effect<void>;
}

export class Sessions extends Context.Service<Sessions, SessionsShape>()(
  "@api/auth/sessions"
) {}

export interface SessionsOptions {
  readonly sessionTtl: Duration.Duration;
  readonly updateAge: Duration.Duration;
}

export const make = (options: SessionsOptions) =>
  Effect.gen(function* () {
    const { sessionTtl, updateAge } = options;

    const store = yield* Store.Store;
    const secureRandom = yield* SecureRandom.SecureRandom;
    const digest = yield* Digest.Digest;

    const hashToken = Effect.fnUntraced(function* (token: SessionToken) {
      return yield* digest
        .digest(Digest.sha256, new TextEncoder().encode(Redacted.value(token)))
        .pipe(Effect.map(Hex.encode));
    });

    return Sessions.of({
      create: Effect.fn("sessions.create")(function* (input) {
        const now = yield* DateTime.now;

        const sessionToken = SessionToken.make(
          Redacted.make(Base64Url.encode(yield* secureRandom.randomBytes(32)))
        );

        const expiresAt = DateTime.addDuration(now, sessionTtl);

        const session = Session.make({
          id: SessionId.make(yield* secureRandom.uuidV4()),
          userId: input.userId,
          expiresAt,
          createdAt: now,
          updatedAt: now,
        });

        yield* store.createSession({
          session,
          tokenHash: yield* hashToken(sessionToken),
        });

        return { sessionToken, expiresAt };
      }),
      verify: Effect.fn("sessions.verify")(
        function* (input) {
          const session = yield* store.findSessionByTokenHash({
            tokenHash: yield* hashToken(input.token),
          });

          const user = yield* store.findUserById({ id: session.userId });

          const now = yield* DateTime.now;

          if (DateTime.isGreaterThanOrEqualTo(now, session.expiresAt)) {
            yield* store.deleteSession({ id: session.id });

            return yield* InvalidSession.make();
          }

          const renewAfter = session.expiresAt.pipe(
            DateTime.subtractDuration(sessionTtl),
            DateTime.addDuration(updateAge)
          );

          if (DateTime.isGreaterThanOrEqualTo(now, renewAfter)) {
            const renewed = Session.make({
              ...session,
              expiresAt: DateTime.addDuration(now, sessionTtl),
              updatedAt: now,
            });

            yield* store.updateSession({ session: renewed });

            return { user, session: renewed };
          }

          return { user, session };
        },
        (E) =>
          E.pipe(
            Effect.catchTags({ UserNotFound: () => SessionNotFound.make() })
          )
      ),
      revoke: Effect.fn("sessions.revoke")(function* (input) {
        yield* store.deleteSession({ id: input.sessionId });
      }),
    });
  });

export const layerWithOptions = (options: SessionsOptions) =>
  Layer.effect(Sessions, make(options));

export const config: Config.Config<SessionsOptions> = Config.all({
  sessionTtl: Config.Duration("SESSION_TTL").pipe(
    Config.withDefault(Duration.days(30))
  ),
  updateAge: Config.Duration("SESSION_UPDATE_AGE").pipe(
    Config.withDefault(Duration.days(1))
  ),
});
