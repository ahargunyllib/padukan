import { oauthStateCookie, sessionTokenCookie } from "@padukan/api";
import type { SignedSessionToken } from "@padukan/domain";
import type { Duration } from "effect";
import { DateTime, Effect } from "effect";
import type { Cookies } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

type CookieOptions = NonNullable<Cookies.Cookie["options"]>;

const base = {
  httpOnly: true,
  secure: true,
  sameSite: "lax",
} as const satisfies CookieOptions;

export const sessionTokenCookieOptions = (input: {
  readonly maxAge: Duration.Input;
}) => ({ ...base, path: "/", maxAge: input.maxAge }) satisfies CookieOptions;

export const oauthStateCookieOptions = {
  ...base,
  path: "/auth/google",
} as const satisfies CookieOptions;

export const expired = (input: {
  readonly options: CookieOptions;
}): CookieOptions => ({
  ...input.options,
  maxAge: 0,
});

export const setSessionCookie = (input: {
  readonly signed: SignedSessionToken;
  readonly expiresAt: DateTime.DateTime;
}) =>
  Effect.gen(function* () {
    const maxAge = DateTime.distance(yield* DateTime.now, input.expiresAt);
    yield* HttpApiBuilder.securitySetCookie(
      sessionTokenCookie,
      input.signed,
      sessionTokenCookieOptions({ maxAge })
    );
  });

export const clearSessionCookie = HttpApiBuilder.securitySetCookie(
  sessionTokenCookie,
  "",
  expired({ options: sessionTokenCookieOptions({ maxAge: 0 }) })
);

export const setOAuthStateCookie = (input: { readonly value: string }) =>
  HttpApiBuilder.securitySetCookie(
    oauthStateCookie,
    input.value,
    oauthStateCookieOptions
  );

export const clearOAuthStateCookie = HttpApiBuilder.securitySetCookie(
  oauthStateCookie,
  "",
  expired({ options: oauthStateCookieOptions })
);
