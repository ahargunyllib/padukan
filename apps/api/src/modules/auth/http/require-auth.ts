import { CurrentUser, RequireAuth, Unauthorized } from "@padukan/api";
import { Effect, Layer } from "effect";

import * as Allowlist from "../allowlist";
import * as Sessions from "../sessions";
import * as SessionCookie from "./session-cookie";

export const make = Effect.gen(function* () {
  const allowlist = yield* Allowlist.Allowlist;
  const sessions = yield* Sessions.Sessions;
  const sessionCookie = yield* SessionCookie.SessionCookie;

  return RequireAuth.of({
    sessionTokenCookie: Effect.fnUntraced(
      function* (httpEffect, { credential: raw }) {
        const token = yield* sessionCookie.verify({ raw });
        const { user, session } = yield* sessions.verify({ token });
        // Also checked here, so removing an email locks out live Sessions.
        yield* allowlist.check({ email: user.email });

        return yield* Effect.provideService(
          httpEffect,
          CurrentUser,
          CurrentUser.of({ user, session, token })
        );
      },
      (E) =>
        E.pipe(
          Effect.catchTags({
            SessionNotFound: () => Unauthorized.make(),
            InvalidSession: () => Unauthorized.make(),
            EmailNotAllowlisted: () => Unauthorized.make(),
          })
        )
    ),
  });
});

export const layer = Layer.effect(RequireAuth, make);
