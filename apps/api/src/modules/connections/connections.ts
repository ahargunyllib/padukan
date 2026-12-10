import { Config, Layer } from "effect";

import * as OAuthState from "../auth/oauth-state";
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

/** Connect, Store and TokenService, ready for the HTTP handlers and sync. */
export const layerWithOptions = (o: ConnectionsOptions) => {
  const base = Layer.mergeAll(
    Store.layer,
    TokenCipher.layerWithOptions(o.tokenCipher),
    Providers.registryLayer(o.providers)
  );

  const tokens = TokenService.layer.pipe(Layer.provideMerge(base));

  return Connect.layer.pipe(
    Layer.provide(OAuthState.layerWithOptions(o.oauthState)),
    Layer.provideMerge(tokens)
  );
};
