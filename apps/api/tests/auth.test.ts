import { Email } from "@padukan/domain";
import {
  Cause,
  Duration,
  Effect,
  Exit,
  Layer,
  Predicate,
  Redacted,
} from "effect";
import { Base64Url } from "effect/encoding";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { describe, expect, it } from "vite-plus/test";

import * as Allowlist from "../src/modules/auth/allowlist.ts";
import * as Google from "../src/modules/auth/google.ts";
import * as Redirects from "../src/modules/auth/http/redirects.ts";
import * as OAuthState from "../src/modules/auth/oauth-state.ts";
import * as Signer from "../src/modules/auth/signer.ts";

const failureTag = <A, E>(exit: Exit.Exit<A, E>): string => {
  if (Exit.isSuccess(exit)) {
    return "success";
  }

  const error = Cause.squash(exit.cause);

  return Predicate.hasProperty(error, "_tag") ? String(error._tag) : "defect";
};

describe("Redirects.returnToPath", () => {
  it.each([
    [undefined, "/"],
    ["/today", "/today"],
    ["/issues?view=mine", "/issues?view=mine"],
    ["https://evil.example", "/"],
    ["//evil.example", "/"],
    ["/\\evil.example", "/"],
    ["today", "/"],
  ])("maps %s to %s", (raw, expected) => {
    expect(Redirects.returnToPath(raw)).toBe(expected);
  });

  it("puts the sign-in error code in the query", () => {
    expect(Redirects.errorPath("access_denied")).toBe(
      "/?signInError=access_denied"
    );
  });
});

const runWithSigner = async <A, E>(
  effect: Effect.Effect<A, E, Signer.Signer>,
  secret = "secret-one"
) =>
  await Effect.runPromiseExit(
    effect.pipe(
      Effect.provide(Signer.layerWithOptions({ secret: Redacted.make(secret) }))
    )
  );

describe("signed values", () => {
  it("reads back what it signed", async () => {
    const exit = await runWithSigner(
      Effect.gen(function* () {
        const signer = yield* Signer.Signer;
        const { signed } = yield* signer.sign({ value: "hello" });

        return yield* signer.unsign({ signed });
      })
    );

    expect(exit).toStrictEqual(Exit.succeed({ value: "hello" }));
  });

  it("rejects a changed value", async () => {
    const exit = await runWithSigner(
      Effect.gen(function* () {
        const signer = yield* Signer.Signer;
        const { signed } = yield* signer.sign({ value: "hello" });

        return yield* signer.unsign({
          signed: signed.replace("hello", "hullo"),
        });
      })
    );

    expect(failureTag(exit)).toBe("InvalidSignature");
  });

  it("rejects a value signed with another key", async () => {
    const signedElsewhere = await Effect.runPromise(
      Effect.gen(function* () {
        const signer = yield* Signer.Signer;

        return yield* signer.sign({ value: "hello" });
      }).pipe(
        Effect.provide(
          Signer.layerWithOptions({ secret: Redacted.make("secret-two") })
        )
      )
    );

    const exit = await runWithSigner(
      Effect.gen(function* () {
        const signer = yield* Signer.Signer;

        return yield* signer.unsign({ signed: signedElsewhere.signed });
      })
    );

    expect(failureTag(exit)).toBe("InvalidSignature");
  });
});

describe("the OAuth state cookie", () => {
  const payload = {
    state: "state",
    codeVerifier: "verifier",
    nonce: "nonce",
    returnTo: "/today",
  };

  const roundTrip = async (ttl: Duration.Duration) =>
    await Effect.gen(function* () {
      const oauthState = yield* OAuthState.OAuthState;
      const { sealedState } = yield* oauthState.sign({ payload });

      return yield* oauthState.verify({ raw: Redacted.make(sealedState) });
    }).pipe(
      Effect.provide(
        OAuthState.layerWithOptions({
          signingKey: Redacted.make("state-key"),
          ttl,
        })
      ),
      Effect.runPromiseExit
    );

  it("reads back an unexpired state", async () => {
    const exit = await roundTrip(Duration.minutes(10));
    expect(Exit.isSuccess(exit) && exit.value.payload.returnTo).toBe("/today");
  });

  it("rejects an expired state", async () => {
    const exit = await roundTrip(Duration.zero);
    expect(failureTag(exit)).toBe("InvalidOAuthState");
  });
});

interface IdTokenClaims {
  readonly iss: string;
  readonly aud: string;
  readonly exp: number;
  readonly nonce: string;
  readonly email_verified: boolean;
}

describe("Google.readIdToken", () => {
  const clientId = "client-id.apps.googleusercontent.com";
  const nowSeconds = Math.floor(Date.now() / 1000);

  const idToken = (claims: Partial<IdTokenClaims>) =>
    [
      Base64Url.encode(JSON.stringify({ alg: "RS256" })),
      Base64Url.encode(
        JSON.stringify({
          iss: "https://accounts.google.com",
          aud: clientId,
          exp: nowSeconds + 600,
          sub: "google-subject",
          nonce: "nonce",
          email: "Owner@Example.com",
          email_verified: true,
          name: "Owner",
          ...claims,
        })
      ),
      "signature",
    ].join(".");

  const read = async (token: string) =>
    await Effect.gen(function* () {
      const google = yield* Google.Google;

      return yield* google.readIdToken({ idToken: token, nonce: "nonce" });
    }).pipe(
      Effect.provide(
        Google.layerWithOptions({
          clientId,
          clientSecret: Redacted.make("secret"),
          redirectUri: new URL("http://localhost:3100/auth/google/callback"),
        }).pipe(Layer.provide(FetchHttpClient.layer))
      ),
      Effect.runPromiseExit
    );

  it("returns the subject, a lower-cased email and the name", async () => {
    const exit = await read(idToken({}));
    expect(exit).toStrictEqual(
      Exit.succeed({
        subject: "google-subject",
        email: "owner@example.com",
        name: "Owner",
      })
    );
  });

  it.each([
    ["another audience", { aud: "someone-else" }],
    ["another nonce", { nonce: "replayed" }],
    ["an expired token", { exp: nowSeconds - 1 }],
    ["another issuer", { iss: "https://evil.example" }],
  ])("rejects %s", async (_, claims) => {
    const exit = await read(idToken(claims));
    expect(failureTag(exit)).toBe("InvalidIdToken");
  });

  it("rejects an unverified email", async () => {
    const exit = await read(idToken({ email_verified: false }));
    expect(failureTag(exit)).toBe("GoogleEmailNotVerified");
  });
});

describe("Allowlist.check", () => {
  const allowlist = Allowlist.make({
    emails: Allowlist.parse(" Ada@Example.com, ,grace@example.com "),
  });

  const check = (email: string) =>
    Effect.runSync(Effect.exit(allowlist.check({ email: Email.make(email) })));

  it("lets listed emails in, ignoring case and spaces", () => {
    expect(failureTag(check("ada@example.com"))).toBe("success");
    expect(failureTag(check("GRACE@example.com"))).toBe("success");
  });

  it("refuses emails that are not listed", () => {
    expect(failureTag(check("eve@example.com"))).toBe("EmailNotAllowlisted");
  });

  it("refuses everyone when the list is empty", () => {
    expect(Allowlist.parse(" , ").size).toBe(0);
  });
});
