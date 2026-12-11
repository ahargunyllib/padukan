import type { ProviderId } from "@padukan/domain";
import { ConnectableProviderId } from "@padukan/domain";
import { Option, Schema } from "effect";

/** How each Provider is named in the UI. Native is Padukan's own tracker. */
export const providerNames: Record<ProviderId, string> = {
  linear: "Linear",
  github: "GitHub",
  native: "Padukan",
};

/**
 * The button that signs in to each Provider. Linear connects the workspace
 * the User is signed in to. GitHub connects every account the Padukan app is
 * installed on.
 */
export const connectLabels: Record<ConnectableProviderId, string> = {
  linear: "Connect a Linear workspace",
  github: "Connect GitHub",
};

/**
 * The word for what one Connection is in each Provider, as in "GitHub
 * account octocat" on a Connection's page.
 */
export const accountNouns: Record<ProviderId, string> = {
  linear: "workspace",
  github: "account",
  native: "list",
};

/** What one Connection is in each Provider, for the Connections page. */
export const connectionHints: Record<ProviderId, string> = {
  linear:
    "Each workspace you connect is one Connection. To add another, connect again while signed in to it.",
  github:
    "Each account or organization where the Padukan app is installed is one Connection. To add another, or to choose which repositories Padukan sees, install the app on it.",
  native:
    "Your own list of to-dos, kept in Padukan. Everyone has one, so there’s nothing to connect or disconnect.",
};

/**
 * The button for a Provider whose app is installed on each account, such as
 * GitHub. Connecting again only reconnects the accounts the app is already
 * on, so adding one starts at the install page. It says what it does:
 * install the app somewhere new.
 */
export const installLabels: Record<
  ConnectableProviderId,
  Option.Option<string>
> = {
  linear: Option.none(),
  github: Option.some("Install on another account"),
};

/** Every Provider, in the order the Connections page lists them. */
export const providerOrder: readonly ProviderId[] = [
  "linear",
  "github",
  "native",
];

/**
 * Whether the User connects this Provider by signing in to it. The Native
 * Connection is made for them, and it can't be disconnected.
 */
export const isConnectable = Schema.is(ConnectableProviderId);

/** The browser leaves the app here, so the Worker can start OAuth. */
export const connectHref = (provider: ConnectableProviderId) =>
  `/connections/${provider}/authorize`;

/** The browser leaves the app here, so the Worker opens the install page. */
export const installHref = (provider: ConnectableProviderId) =>
  `/connections/${provider}/install`;
