import {
  GitHub,
  GitHubFake,
  Linear,
  LinearFake,
  ProviderRegistry,
  UnknownProvider,
} from "@padukan/providers";
import type { Provider } from "@padukan/providers";
import { Config, Effect, Layer, Option, Redacted } from "effect";
import type { Digest } from "effect/crypto";
import type { HttpClient } from "effect/http";
import { HttpRouter, HttpServerResponse } from "effect/http";

import * as Native from "../native/native-provider";

/** A value CI may pass as "" when it is unset. */
const optionalString = (name: string) =>
  Config.String(name).pipe(
    Config.withDefault(""),
    Config.map((value) => Option.liftPredicate(value, (v) => v !== ""))
  );

const optionalSecret = (name: string) =>
  Config.Redacted(name).pipe(
    Config.option,
    Config.map(Option.filter((value) => Redacted.value(value) !== ""))
  );

/**
 * Which Linear and which GitHub the Worker talks to. `fake` serves sample
 * data from memory, so everything can be built and tried before an OAuth app
 * exists. `linear` and `github` need the app's client id and secret.
 */
export const config = Config.all({
  linear: Config.Literals(["fake", "linear"], "LINEAR_PROVIDER"),
  linearRedirectUri: Config.URL("LINEAR_REDIRECT_URI"),
  linearClientId: optionalString("LINEAR_CLIENT_ID"),
  linearClientSecret: optionalSecret("LINEAR_CLIENT_SECRET"),
  // Unset means fake, so a deploy without GitHub settings still starts.
  github: Config.Literals(["", "fake", "github"], "GITHUB_PROVIDER").pipe(
    Config.withDefault(""),
    Config.map((value) => (value === "" ? "fake" : value))
  ),
  // Unset means the GitHub callback on the Linear redirect URI's origin.
  githubRedirectUri: optionalString("GITHUB_REDIRECT_URI"),
  // The app's URL name. Without it, connecting before installing the app
  // explains what to do instead of opening the install page.
  githubAppSlug: optionalString("GITHUB_APP_SLUG"),
  githubClientId: optionalString("GITHUB_CLIENT_ID"),
  githubClientSecret: optionalSecret("GITHUB_CLIENT_SECRET"),
});

export type ProvidersOptions = Config.Success<typeof config>;

const githubRedirectUri = (options: ProvidersOptions) =>
  Option.match(options.githubRedirectUri, {
    onNone: () =>
      new URL("/connections/github/callback", options.linearRedirectUri),
    onSome: (value) => new URL(value),
  });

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

const githubLayer = (
  options: ProvidersOptions
): Layer.Layer<
  GitHub.GitHubProvider,
  never,
  Digest.Digest | HttpClient.HttpClient
> => {
  const redirectUri = githubRedirectUri(options);

  if (options.github === "fake") {
    return GitHubFake.layer(GitHubFake.fakeOptions(redirectUri));
  }

  if (
    Option.isNone(options.githubClientId) ||
    Option.isNone(options.githubClientSecret)
  ) {
    return Layer.effect(
      GitHub.GitHubProvider,
      Effect.die(
        new Error(
          "GITHUB_PROVIDER=github needs GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET"
        )
      )
    );
  }

  return GitHub.layer({
    appSlug: options.githubAppSlug,
    clientId: options.githubClientId.value,
    clientSecret: options.githubClientSecret.value,
    redirectUri,
  });
};

/** The ProviderRegistry with every Provider this Worker can use. */
export const registryLayer = (options: ProvidersOptions) =>
  Layer.effect(
    ProviderRegistry,
    Effect.gen(function* () {
      const providers: readonly Provider[] = [
        yield* Linear.LinearProvider,
        yield* GitHub.GitHubProvider,
        yield* Native.NativeProvider,
      ];

      return ProviderRegistry.of({
        get: (id) => {
          const found = providers.find((provider) => provider.id === id);

          return found === undefined
            ? Effect.fail(new UnknownProvider({ provider: id }))
            : Effect.succeed(found);
        },
      });
    })
  ).pipe(
    Layer.provide([linearLayer(options), githubLayer(options), Native.layer])
  );

const consentRoute = (
  path: HttpRouter.PathInput,
  page: (query: URLSearchParams) => string
) =>
  HttpRouter.add("GET", path, (request) =>
    Effect.succeed(
      HttpServerResponse.html(
        page(new URL(request.url, "http://localhost").searchParams)
      )
    )
  );

/** The fake Providers' consent screens. Mounted only for a fake Provider. */
export const fakeRoutes = (options: ProvidersOptions) =>
  Layer.mergeAll(
    options.linear === "fake"
      ? consentRoute(LinearFake.CONSENT_PATH, LinearFake.consentPage)
      : Layer.empty,
    options.github === "fake"
      ? consentRoute(GitHubFake.CONSENT_PATH, GitHubFake.consentPage)
      : Layer.empty
  );
