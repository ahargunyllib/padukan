import {
  Linear,
  LinearFake,
  ProviderRegistry,
  UnknownProvider,
} from "@padukan/providers";
import { Config, Effect, Layer, Option, Redacted } from "effect";
import type { Digest } from "effect/crypto";
import type { HttpClient } from "effect/http";
import { HttpRouter, HttpServerResponse } from "effect/http";

/**
 * Which Linear the Worker talks to. `fake` serves sample workspaces from
 * memory, so everything can be built and tried before a Linear OAuth app
 * exists. `linear` needs the client id and secret.
 */
export const config = Config.all({
  linear: Config.Literals(["fake", "linear"], "LINEAR_PROVIDER"),
  linearRedirectUri: Config.URL("LINEAR_REDIRECT_URI"),
  // Optional while Linear is fake. CI passes an unset value as "".
  linearClientId: Config.String("LINEAR_CLIENT_ID").pipe(
    Config.withDefault(""),
    Config.map((value) => Option.liftPredicate(value, (v) => v !== ""))
  ),
  linearClientSecret: Config.Redacted("LINEAR_CLIENT_SECRET").pipe(
    Config.option,
    Config.map(Option.filter((value) => Redacted.value(value) !== ""))
  ),
});

export type ProvidersOptions = Config.Success<typeof config>;

const linearLayer = (
  options: ProvidersOptions
): Layer.Layer<
  Linear.LinearProvider,
  never,
  Digest.Digest | HttpClient.HttpClient
> => {
  if (options.linear === "fake") {
    return LinearFake.layer(LinearFake.fakeOptions(options.linearRedirectUri));
  }

  if (
    Option.isNone(options.linearClientId) ||
    Option.isNone(options.linearClientSecret)
  ) {
    return Layer.effect(
      Linear.LinearProvider,
      Effect.die(
        new Error(
          "LINEAR_PROVIDER=linear needs LINEAR_CLIENT_ID and LINEAR_CLIENT_SECRET"
        )
      )
    );
  }

  return Linear.layer({
    clientId: options.linearClientId.value,
    clientSecret: options.linearClientSecret.value,
    redirectUri: options.linearRedirectUri,
  });
};

/** The ProviderRegistry with every Provider this Worker can use. */
export const registryLayer = (options: ProvidersOptions) =>
  Layer.effect(
    ProviderRegistry,
    Effect.gen(function* () {
      const linear = yield* Linear.LinearProvider;

      return ProviderRegistry.of({
        get: (id) =>
          id === linear.id
            ? Effect.succeed(linear)
            : Effect.fail(new UnknownProvider({ provider: id })),
      });
    })
  ).pipe(Layer.provide(linearLayer(options)));

/** The fake Linear's consent screen. Only mounted when Linear is fake. */
export const fakeRoutes = (options: ProvidersOptions) =>
  options.linear === "fake"
    ? HttpRouter.add("GET", LinearFake.CONSENT_PATH, (request) =>
        Effect.succeed(
          HttpServerResponse.html(
            LinearFake.consentPage(
              new URL(request.url, "http://localhost").searchParams
            )
          )
        )
      )
    : Layer.empty;
