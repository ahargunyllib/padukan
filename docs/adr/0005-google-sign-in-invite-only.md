# Sign in with Google only, hand-written in Effect, behind an allowlist

A User signs in with Google and nothing else. The Worker runs the OpenID Connect flow itself: PKCE, a nonce, and a signed `oauth_state` cookie on the way out. On the way back it checks the ID token's audience, issuer, expiry, nonce and `email_verified`. A Session is a random token kept in an HMAC-signed `session_token` cookie. D1 stores only its SHA-256 hash. Sessions last 30 days and renew after one day of use. This follows the same pattern as the `home` project, cut down to Google. It is about 600 lines of Effect, with no extra runtime dependency and no extra tables. A third-party auth library would add CPU per request on the 10 ms Free plan, plus its own schema, upgrade path and error channel outside Effect.

Only emails in `USER_ALLOWLIST` may sign in. The check runs on every sign-in and on every request that needs a signed-in User, so removing an email locks that person out as soon as the new list is deployed. Padukan is built to be multi-user, but it opens up in stages: widening the list is the plan, removing the check is not. A missing or empty list lets nobody in.

**Revisit when:** Padukan opens to everyone (replace the list with a waitlist or invite codes in D1), someone needs a second sign-in method, or the list grows past what fits comfortably in one secret.

## Considered Options

- **better-auth via `@alchemy.run/better-auth`.** Rejected: it brings its own tables (`account`, `verification`), its own error and config model, and more work per request than this flow needs. Its main value, many sign-in methods, is not needed.
- **Cloudflare Access in front of the Worker.** Rejected: it gates who reaches the app, but the app still needs its own User and Session to own Connections. It would also tie local development to Cloudflare.
- **Open sign-up from day one.** Rejected for now: the Free plan's daily request and D1 write budgets are shared by every User, and abuse handling doesn't exist yet.

## Consequences

- Removing an email takes effect on the next deploy. Their User and Sessions stay in D1 until someone deletes them.
- Google is the only way back in. If a User loses their Google account, they lose their Padukan User.
- The Google OAuth client must list both callback URLs: `http://localhost:3100/auth/google/callback` and `https://padukan.ahargunyllib.dev/auth/google/callback`.
