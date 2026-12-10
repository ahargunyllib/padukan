import { Config, Layer } from "effect";

import * as Allowlist from "./allowlist";
import * as Google from "./google";
import * as GoogleSignIn from "./google-sign-in";
import * as SessionCookie from "./http/session-cookie";
import * as OAuthState from "./oauth-state";
import * as Sessions from "./sessions";
import * as SignIn from "./sign-in";
import * as Store from "./store";

export const config = Config.all({
  allowlist: Allowlist.config,
  google: Google.config,
  oauthState: OAuthState.config,
  sessions: Sessions.config,
  sessionCookie: SessionCookie.config,
});

export const layerWithOptions = (o: Config.Success<typeof config>) =>
  Layer.mergeAll(
    GoogleSignIn.layer.pipe(
      Layer.provide([
        Google.layerWithOptions(o.google),
        OAuthState.layerWithOptions(o.oauthState),
      ])
    ),
    SignIn.layer,
    SessionCookie.layerWithOptions(o.sessionCookie)
  ).pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        Sessions.layerWithOptions(o.sessions),
        Allowlist.layerWithOptions(o.allowlist)
      )
    ),
    Layer.provide(Store.layer)
  );
