import type { ProviderId } from "@padukan/domain";
import { Option } from "effect";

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

/** What one Connection is in each Provider, for the Connections page. */
export const connectionHints: Record<ProviderId, string> = {
  linear:
    "Each workspace you connect is one Connection. To add another, connect again while signed in to it.",
  github:
    "Each account or organization where the Padukan app is installed is one Connection. To add another, or to choose which repositories Padukan sees, install the app on it.",
};

/**
 * The button for a Provider whose app is installed on each account, such as
 * GitHub. Connecting again only reconnects the accounts the app is already
 * on, so adding one starts at the install page.
 */
export const installLabels: Record<ProviderId, Option.Option<string>> = {
  linear: Option.none(),
  github: Option.some("Add an account or organization"),
};

/** The Providers a User can connect, in the order the UI offers them. */
export const connectableProviders: readonly ProviderId[] = ["linear", "github"];

/** The browser leaves the app here, so the Worker can start OAuth. */
export const connectHref = (provider: ProviderId) =>
  `/connections/${provider}/authorize`;

/** The browser leaves the app here, so the Worker opens the install page. */
export const installHref = (provider: ProviderId) =>
  `/connections/${provider}/install`;
