import { D1Client } from "@effect/sql-d1";
import {
  EmailTaken,
  GoogleSubject,
  PersistenceError,
  Session,
  SessionId,
  SessionNotFound,
  User,
  UserId,
  UserNotFound,
} from "@padukan/domain";
import { Context, Effect, Layer, Schema } from "effect";
import type { SqlError } from "effect/sql";
import { SqlSchema } from "effect/sql";

export interface StoreShape {
  readonly createUser: (input: {
    readonly user: User;
    readonly googleSubject: GoogleSubject;
  }) => Effect.Effect<void, EmailTaken>;
  readonly findUserById: (input: {
    readonly id: UserId;
  }) => Effect.Effect<User, UserNotFound>;
  readonly findUserByGoogleSubject: (input: {
    readonly googleSubject: GoogleSubject;
  }) => Effect.Effect<User, UserNotFound>;

  readonly createSession: (input: {
    readonly session: Session;
    readonly tokenHash: string;
  }) => Effect.Effect<void>;
  readonly findSessionByTokenHash: (input: {
    readonly tokenHash: string;
  }) => Effect.Effect<Session, SessionNotFound>;
  readonly updateSession: (input: {
    readonly session: Session;
  }) => Effect.Effect<void>;
  readonly deleteSession: (input: {
    readonly id: SessionId;
  }) => Effect.Effect<void>;
}

export class Store extends Context.Service<Store, StoreShape>()(
  "@api/auth/store"
) {}

const persistenceDefect =
  (op: string) =>
  (e: SqlError.SqlError): Effect.Effect<never> =>
    Effect.die(PersistenceError.make({ op, cause: e.cause }));

const USER_COLUMNS = "id, email, name, created_at, updated_at";

export const make = Effect.gen(function* () {
  const d1 = yield* D1Client.D1Client;

  return Store.of({
    createUser: Effect.fn("auth.store.createUser")(
      function* (input) {
        yield* SqlSchema.findOne({
          Result: Schema.Struct({ id: UserId }),
          Request: Schema.Struct({ user: User, googleSubject: GoogleSubject }),
          execute: (req) =>
            d1`INSERT INTO users ${d1.insert({ ...req.user, googleSubject: req.googleSubject })} ON CONFLICT DO NOTHING RETURNING id`,
        })(input);
      },
      (E, input) =>
        E.pipe(
          Effect.catchTags({
            SqlError: persistenceDefect("auth.store.createUser"),
            NoSuchElementError: () =>
              EmailTaken.make({ email: input.user.email }),
            SchemaError: (e) => Effect.die(e),
          })
        )
    ),
    findUserById: Effect.fn("auth.store.findUserById")(
      function* (input) {
        return yield* SqlSchema.findOne({
          Result: User,
          Request: Schema.Struct({ id: UserId }),
          execute: (req) =>
            d1`SELECT ${d1.literal(USER_COLUMNS)} FROM users WHERE id = ${req.id}`,
        })(input);
      },
      (E) =>
        E.pipe(
          Effect.catchTags({
            SqlError: persistenceDefect("auth.store.findUserById"),
            NoSuchElementError: () => UserNotFound.make(),
            SchemaError: (e) => Effect.die(e),
          })
        )
    ),
    findUserByGoogleSubject: Effect.fn("auth.store.findUserByGoogleSubject")(
      function* (input) {
        return yield* SqlSchema.findOne({
          Result: User,
          Request: Schema.Struct({ googleSubject: GoogleSubject }),
          execute: (req) =>
            d1`SELECT ${d1.literal(USER_COLUMNS)} FROM users WHERE google_subject = ${req.googleSubject}`,
        })(input);
      },
      (E) =>
        E.pipe(
          Effect.catchTags({
            SqlError: persistenceDefect("auth.store.findUserByGoogleSubject"),
            NoSuchElementError: () => UserNotFound.make(),
            SchemaError: (e) => Effect.die(e),
          })
        )
    ),
    createSession: Effect.fn("auth.store.createSession")(
      function* (input) {
        yield* SqlSchema.void({
          Request: Schema.Struct({
            session: Session,
            tokenHash: Schema.NonEmptyString,
          }),
          execute: (req) =>
            d1`INSERT INTO sessions ${d1.insert({ ...req.session, tokenHash: req.tokenHash })}`,
        })(input);
      },
      (E) =>
        E.pipe(
          Effect.catchTags({
            SqlError: persistenceDefect("auth.store.createSession"),
            SchemaError: (e) => Effect.die(e),
          })
        )
    ),
    findSessionByTokenHash: Effect.fn("auth.store.findSessionByTokenHash")(
      function* (input) {
        return yield* SqlSchema.findOne({
          Result: Session,
          Request: Schema.Struct({ tokenHash: Schema.NonEmptyString }),
          execute: (req) =>
            d1`SELECT id, user_id, expires_at, created_at, updated_at FROM sessions WHERE token_hash = ${req.tokenHash}`,
        })(input);
      },
      (E) =>
        E.pipe(
          Effect.catchTags({
            SqlError: persistenceDefect("auth.store.findSessionByTokenHash"),
            NoSuchElementError: () => SessionNotFound.make(),
            SchemaError: (e) => Effect.die(e),
          })
        )
    ),
    updateSession: Effect.fn("auth.store.updateSession")(
      function* (input) {
        yield* SqlSchema.void({
          Request: Schema.Struct({ session: Session }),
          execute: (req) =>
            d1`UPDATE sessions SET ${d1.update(req.session, ["id"])} WHERE id = ${req.session.id}`,
        })(input);
      },
      (E) =>
        E.pipe(
          Effect.catchTags({
            SqlError: persistenceDefect("auth.store.updateSession"),
            SchemaError: (e) => Effect.die(e),
          })
        )
    ),
    deleteSession: Effect.fn("auth.store.deleteSession")(
      function* (input) {
        yield* SqlSchema.void({
          Request: Schema.Struct({ id: SessionId }),
          execute: (req) => d1`DELETE FROM sessions WHERE id = ${req.id}`,
        })(input);
      },
      (E) =>
        E.pipe(
          Effect.catchTags({
            SqlError: persistenceDefect("auth.store.deleteSession"),
            SchemaError: (e) => Effect.die(e),
          })
        )
    ),
  });
});

export const layer = Layer.effect(Store, make);
