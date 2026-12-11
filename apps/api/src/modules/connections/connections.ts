import { Config, Layer } from "effect";

import * as OAuthState from "../auth/oauth-state";
import * as NativeConnection from "../native/native-connection";
import * as Connect from "./connect";
import * as Providers from "./providers";
import * as Store from "./store";
import * as TokenCipher from "./token-cipher";
import * as TokenService from "./token-service";

export const config = Config.all({
  oauthState: OAuthState.config,
  providers: Providers.config,
  tokenCipher: TokenCipher.config,
});

export type ConnectionsOptions = Config.Success<typeof config>;

/**
 * Connect, Store, TokenService and the Native Connection, ready for the HTTP
 * handlers, sign-in and sync.
 */
export const layerWithOptions = (o: ConnectionsOptions) => {
  const base = Layer.mergeAll(
    Store.layer,
    TokenCipher.layerWithOptions(o.tokenCipher),
    Providers.registryLayer(o.providers)
  );

  const tokens = TokenService.layer.pipe(Layer.provideMerge(base));

  return Layer.mergeAll(
    Connect.layer.pipe(
      Layer.provide(OAuthState.layerWithOptions(o.oauthState))
    ),
    NativeConnection.layer
  ).pipe(Layer.provideMerge(tokens));
};
