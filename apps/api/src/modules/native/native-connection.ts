import { D1Client } from "@effect/sql-d1";
import type { UserId } from "@padukan/domain";
import { PersistenceError } from "@padukan/domain";
import { Context, DateTime, Effect, Layer } from "effect";
import { SecureRandom } from "effect/crypto";
import type { SqlError } from "effect/sql";

import { LIST } from "./native-provider";

export interface NativeConnectionShape {
  /**
   * Makes the User's Native Connection and its list, unless they exist. It
   * has no Credential, and its Identity is the User.
   */
  readonly ensure: (input: {
    readonly userId: UserId;
    readonly name: string;
  }) => Effect.Effect<void>;
}

export class NativeConnection extends Context.Service<
  NativeConnection,
  NativeConnectionShape
>()("@api/native/NativeConnection") {}

const persistenceDefect =
  (op: string) =>
  (e: SqlError.SqlError): Effect.Effect<never> =>
    Effect.die(PersistenceError.make({ op, cause: e }));

export const make = Effect.gen(function* () {
  const d1 = yield* D1Client.D1Client;
  const random = yield* SecureRandom.SecureRandom;

  return NativeConnection.of({
    ensure: Effect.fn("native.ensure")(
      function* ({ userId, name }) {
        const at = DateTime.formatIso(yield* DateTime.now);

        yield* d1.batch([
          d1`INSERT INTO connection ${d1.insert({
            id: yield* random.uuidV4(),
            userId,
            credentialId: null,
            provider: "native",
            externalAccountId: userId,
            label: "Personal",
            displayName: "Padukan",
            identityExternalId: userId,
            identityName: name,
            createdAt: at,
            updatedAt: at,
          })} ON CONFLICT (user_id, provider, external_account_id) DO NOTHING`,
          // Followed, so every Issue in the list syncs, assigned or not.
          d1`INSERT INTO source (id, connection_id, external_id, kind, name, key, followed)
            SELECT ${yield* random.uuidV4()}, id, ${LIST.externalId}, ${LIST.kind},
              ${LIST.name}, ${LIST.key}, 1
            FROM connection
            WHERE user_id = ${userId} AND provider = 'native'
              AND external_account_id = ${userId}
            ON CONFLICT (connection_id, external_id) DO NOTHING`,
        ]);
      },
      Effect.catchTag("SqlError", persistenceDefect("native.ensure"))
    ),
  });
});

export const layer = Layer.effect(NativeConnection, make);
