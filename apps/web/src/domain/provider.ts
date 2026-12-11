import type { ProviderId } from "@padukan/domain";

/** How each Provider is named in the UI. */
export const providerNames: Record<ProviderId, string> = {
  linear: "Linear",
  github: "GitHub",
};

/** What one Connection is in each Provider, for "Connect a …" buttons. */
export const accountNames: Record<ProviderId, string> = {
  linear: "Linear workspace",
  github: "GitHub account",
};

/** The Providers a User can connect, in the order the UI offers them. */
export const connectableProviders: readonly ProviderId[] = ["linear", "github"];

/** The browser leaves the app here, so the Worker can start OAuth. */
export const connectHref = (provider: ProviderId) =>
  `/connections/${provider}/authorize`;
