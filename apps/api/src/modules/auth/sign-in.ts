import type {
  EmailNotAllowlisted,
  EmailTaken,
  SessionToken,
} from "@padukan/domain";
import { GoogleSubject, User, UserId } from "@padukan/domain";
import { Context, DateTime, Effect, Layer, Option } from "effect";
import { SecureRandom } from "effect/crypto";

import * as NativeConnection from "../native/native-connection";
import * as Allowlist from "./allowlist";
import type { GoogleIdentity } from "./google-sign-in";
import * as Sessions from "./sessions";
import * as Store from "./store";

export interface SignInShape {
  readonly complete: (input: {
    readonly identity: GoogleIdentity;
  }) => Effect.Effect<
    {
      readonly sessionToken: SessionToken;
      readonly expiresAt: DateTime.DateTime;
    },
    EmailNotAllowlisted | EmailTaken
  >;
}

export class SignIn extends Context.Service<SignIn, SignInShape>()(
  "@api/auth/sign-in"
) {}

export const make = Effect.gen(function* () {
  const allowlist = yield* Allowlist.Allowlist;
  const store = yield* Store.Store;
  const sessions = yield* Sessions.Sessions;
  const secureRandom = yield* SecureRandom.SecureRandom;
  const native = yield* NativeConnection.NativeConnection;

  const findOrCreateUser = Effect.fn("sign-in.findOrCreateUser")(function* (
    identity: GoogleIdentity
  ) {
    const googleSubject = GoogleSubject.make(identity.subject);

    const known = yield* store.findUserByGoogleSubject({ googleSubject }).pipe(
      Effect.asSome,
      Effect.catchTag("UserNotFound", () => Effect.succeedNone)
    );

    if (Option.isSome(known)) {
      return known.value;
    }

    const now = yield* DateTime.now;

    const user = User.make({
      id: UserId.make(yield* secureRandom.uuidV4()),
      email: identity.email,
      name: identity.name,
      createdAt: now,
      updatedAt: now,
    });

    yield* store.createUser({ user, googleSubject });

    return user;
  });

  return SignIn.of({
    complete: Effect.fn("sign-in.complete")(function* (input) {
      // Checked on every sign-in, so removing an email also stops a known User.
      yield* allowlist.check({ email: input.identity.email });

      const user = yield* findOrCreateUser(input.identity);
      // Every User has the Native tracker, including Users from before it.
      yield* native.ensure({ userId: user.id, name: user.name });

      return yield* sessions.create({ userId: user.id });
    }),
  });
});

export const layer = Layer.effect(SignIn, make);
