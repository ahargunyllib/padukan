import type { SignInErrorCode } from "@padukan/api";
import { Api, CurrentUser, oauthStateCookie } from "@padukan/api";
import * as Effect from "effect/Effect";
import { HttpServerResponse } from "effect/http";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";

import * as GoogleSignIn from "../google-sign-in";
import * as Sessions from "../sessions";
import * as SignIn from "../sign-in";
import * as Cookies from "./cookies";
import * as Redirects from "./redirects";
import * as SessionCookie from "./session-cookie";

const redirectWithError = (code: SignInErrorCode) =>
  Effect.succeed(HttpServerResponse.redirect(Redirects.errorPath(code)));

export const layer = HttpApiBuilder.group(
  Api,
  "auth",
  Effect.fnUntraced(function* (handlers) {
    const sessionCookie = yield* SessionCookie.SessionCookie;
    const sessions = yield* Sessions.Sessions;
    const googleSignIn = yield* GoogleSignIn.GoogleSignIn;
    const signIn = yield* SignIn.SignIn;

    return handlers.handleAll({
      signInWithGoogle: Effect.fn("api.auth.signInWithGoogle")(function* ({
        query,
      }) {
        const started = yield* googleSignIn.start({
          returnTo: Redirects.returnToPath(query.returnTo),
        });

        yield* Cookies.setOAuthStateCookie({ value: started.oauthStateCookie });

        return HttpServerResponse.redirect(started.authorizationUrl);
      }),
      signInWithGoogleCallback: Effect.fn("api.auth.signInWithGoogleCallback")(
        function* ({ query }) {
          yield* Cookies.clearOAuthStateCookie;

          const { identity, returnTo } = yield* googleSignIn.finish({
            ...query,
            oauthStateCookie:
              yield* HttpApiBuilder.securityDecode(oauthStateCookie),
          });

          const { sessionToken, expiresAt } = yield* signIn.complete({
            identity,
          });

          const { signedSessionToken } = yield* sessionCookie.sign({
            sessionToken,
          });

          yield* Cookies.setSessionCookie({
            signed: signedSessionToken,
            expiresAt,
          });

          return HttpServerResponse.redirect(returnTo);
        },
        (E) =>
          E.pipe(
            Effect.catchTags({
              GoogleDenied: () => redirectWithError("access_denied"),
              InvalidOAuthState: () => redirectWithError("state_mismatch"),
              InvalidCode: () => redirectWithError("invalid_code"),
              InvalidIdToken: () => redirectWithError("invalid_code"),
              GoogleEmailNotVerified: () =>
                redirectWithError("email_not_verified"),
              EmailTaken: () => redirectWithError("email_taken"),
              EmailNotAllowlisted: () => redirectWithError("not_allowlisted"),
            })
          )
      ),
      getSession: Effect.fn("api.auth.getSession")(function* () {
        const currentUser = yield* CurrentUser;

        const { signedSessionToken } = yield* sessionCookie.sign({
          sessionToken: currentUser.token,
        });

        yield* Cookies.setSessionCookie({
          signed: signedSessionToken,
          expiresAt: currentUser.session.expiresAt,
        });

        return { user: currentUser.user, session: currentUser.session };
      }),
      signOut: Effect.fn("api.auth.signOut")(function* () {
        const currentUser = yield* CurrentUser;
        yield* sessions.revoke({ sessionId: currentUser.session.id });
        yield* Cookies.clearSessionCookie;
      }),
    });
  })
);
