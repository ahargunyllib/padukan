/// <reference types="node" />
import { AccessTokenName, AccessTokenSecret, UserId } from "@padukan/domain";
import { Duration, Effect, Exit, Layer, Redacted } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { TestClock } from "effect/testing";
import { describe, expect, it } from "vite-plus/test";

import * as AccessTokens from "../src/modules/access-tokens/access-tokens.ts";
import { makeDatabase } from "./support/sqlite-d1.ts";

const me = UserId.make("7d1c3c58-1111-4222-8333-444455556666");
const someoneElse = UserId.make("7d1c3c58-2222-4222-8333-444455556666");

const NOW = "2026-12-11T00:00:00.000Z";

const setup = () => {
  const database = makeDatabase();

  for (const [n, id] of [me, someoneElse].entries()) {
    database.sqlite
      .prepare(
        `INSERT INTO users (id, email, name, google_subject, created_at, updated_at)
         VALUES (?, ?, 'Sam', ?, ?, ?)`
      )
      .run(id, `sam${n}@example.com`, `google-${n}`, NOW, NOW);
  }

  const run = async <A, E>(
    use: (tokens: AccessTokens.AccessTokensShape) => Effect.Effect<A, E>
  ) =>
    await AccessTokens.AccessTokens.use(use).pipe(
      Effect.provide(
        AccessTokens.layer.pipe(
          Layer.provide([
            database.layer,
            SecureRandom.layerWebCrypto,
            Digest.layerWebCrypto,
          ])
        )
      ),
      Effect.runPromiseExit
    );

  return { sqlite: database.sqlite, run };
};

const name = AccessTokenName.make("Claude Code");

describe("Access Tokens", () => {
  it("keeps the hash of a secret, never the secret", async () => {
    const { sqlite, run } = setup();

    const exit = await run((tokens) => tokens.create({ userId: me, name }));

    if (!Exit.isSuccess(exit)) {
      throw new Error("Creating failed");
    }

    const secret = Redacted.value(exit.value.secret);
    const rows = sqlite.prepare("SELECT * FROM access_token").all();

    expect(secret.slice(0, AccessTokens.SECRET_PREFIX.length)).toBe(
      AccessTokens.SECRET_PREFIX
    );
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(
      secret.slice(AccessTokens.SECRET_PREFIX.length)
    );
  });

  it("finds the User a secret belongs to", async () => {
    const { run } = setup();

    const exit = await run((tokens) =>
      tokens
        .create({ userId: me, name })
        .pipe(Effect.flatMap(({ secret }) => tokens.verify({ secret })))
    );

    expect(Exit.isSuccess(exit) && exit.value.id).toBe(me);
  });

  it("refuses an unknown secret", async () => {
    const { run } = setup();

    const exit = await run((tokens) =>
      tokens.verify({
        secret: AccessTokenSecret.make(Redacted.make("pdk_unknown")),
      })
    );

    expect(exit).toMatchObject({
      _tag: "Failure",
      cause: { reasons: [{ error: { _tag: "InvalidAccessToken" } }] },
    });
  });

  it("revokes only the User's own Access Tokens", async () => {
    const { run } = setup();

    const exit = await run((tokens) =>
      Effect.gen(function* () {
        const { accessToken } = yield* tokens.create({ userId: me, name });

        const refused = yield* Effect.exit(
          tokens.revoke({ userId: someoneElse, id: accessToken.id })
        );

        const stillThere = yield* tokens.list({ userId: me });
        yield* tokens.revoke({ userId: me, id: accessToken.id });
        const gone = yield* tokens.list({ userId: me });

        return { refused, stillThere, gone };
      })
    );

    expect(exit).toMatchObject({
      _tag: "Success",
      value: {
        refused: {
          _tag: "Failure",
          cause: { reasons: [{ error: { _tag: "AccessTokenNotFound" } }] },
        },
        stillThere: [{ name: "Claude Code" }],
        gone: [],
      },
    });
  });

  it("records use at most once an hour", async () => {
    const { sqlite, run } = setup();

    const lastUsed = () =>
      sqlite.prepare("SELECT last_used_at FROM access_token").get()
        ?.last_used_at;

    const exit = await run((tokens) =>
      Effect.gen(function* () {
        const { secret } = yield* tokens.create({ userId: me, name });

        yield* tokens.verify({ secret });
        const first = lastUsed();

        yield* TestClock.adjust(Duration.minutes(30));
        yield* tokens.verify({ secret });
        const soon = lastUsed();

        yield* TestClock.adjust(Duration.minutes(31));
        yield* tokens.verify({ secret });
        const later = lastUsed();

        return { first, soon, later };
      }).pipe(Effect.provide(TestClock.layer()))
    );

    if (!Exit.isSuccess(exit)) {
      throw new Error("Verifying failed");
    }

    const { first, soon, later } = exit.value;

    expect(first).toBeTypeOf("string");
    expect(soon).toBe(first);
    expect(later).not.toBe(first);
  });
});
