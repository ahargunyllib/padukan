import { Schema } from "effect";

import { Timestamp, Uuidv4 } from "./common";

// Provider

/** The trackers Padukan can talk to. Grows one milestone at a time. */
export const ProviderId = Schema.Literals(["linear", "github", "native"]);

export type ProviderId = typeof ProviderId.Type;

/**
 * The Providers a User connects by signing in to them. The Native
 * Connection is made for every User, so nobody connects it.
 */
export const ConnectableProviderId = Schema.Literals(["linear", "github"]);

export type ConnectableProviderId = typeof ConnectableProviderId.Type;

// Connection

export const ConnectionId = Uuidv4.pipe(Schema.brand("ConnectionId"));

export type ConnectionId = typeof ConnectionId.Type;

/** `needs_reconnect` means the Provider refused its Credential. */
export const ConnectionStatus = Schema.Literals(["active", "needs_reconnect"]);

export type ConnectionStatus = typeof ConnectionStatus.Type;

export const ConnectionLabel = Schema.Trimmed.pipe(
  Schema.check(Schema.isNonEmpty(), Schema.isMaxLength(40)),
  Schema.brand("ConnectionLabel")
);

export type ConnectionLabel = typeof ConnectionLabel.Type;

/** One authorized link between a User and one account in a Provider. */
export const Connection = Schema.Struct({
  id: ConnectionId,
  provider: ProviderId,
  label: ConnectionLabel,
  displayName: Schema.String,
  identityName: Schema.String,
  status: ConnectionStatus,
  lastSyncedAt: Schema.OptionFromNullOr(Timestamp),
});

export type Connection = typeof Connection.Type;

// Source

export const SourceId = Uuidv4.pipe(Schema.brand("SourceId"));

export type SourceId = typeof SourceId.Type;

/**
 * A container of Issues inside a Connection, such as a Linear team. A
 * Followed Source is synced in full, not only the Issues assigned to the
 * Identity.
 */
export const Source = Schema.Struct({
  id: SourceId,
  connectionId: ConnectionId,
  name: Schema.String,
  key: Schema.OptionFromNullOr(Schema.String),
  followed: Schema.Boolean,
});

export type Source = typeof Source.Type;

// Errors

export class ConnectionNotFound extends Schema.TaggedError<ConnectionNotFound>()(
  "ConnectionNotFound",
  {},
  { httpApiStatus: 404 }
) {}

export class SourceNotFound extends Schema.TaggedError<SourceNotFound>()(
  "SourceNotFound",
  {},
  { httpApiStatus: 404 }
) {}

/** The Provider refused the Credential. The User has to connect again. */
export class ProviderAuthExpired extends Schema.TaggedError<ProviderAuthExpired>()(
  "ProviderAuthExpired",
  {},
  { httpApiStatus: 409 }
) {}

export class ProviderRateLimited extends Schema.TaggedError<ProviderRateLimited>()(
  "ProviderRateLimited",
  { retryAfterSeconds: Schema.Finite },
  { httpApiStatus: 429 }
) {}

export class ProviderForbidden extends Schema.TaggedError<ProviderForbidden>()(
  "ProviderForbidden",
  {},
  { httpApiStatus: 403 }
) {}

export class ProviderNotFound extends Schema.TaggedError<ProviderNotFound>()(
  "ProviderNotFound",
  {},
  { httpApiStatus: 404 }
) {}

export class ProviderUnavailable extends Schema.TaggedError<ProviderUnavailable>()(
  "ProviderUnavailable",
  { reason: Schema.String },
  { httpApiStatus: 502 }
) {}

export type ProviderError =
  | ProviderAuthExpired
  | ProviderRateLimited
  | ProviderForbidden
  | ProviderNotFound
  | ProviderUnavailable;

export const ProviderError = Schema.Union([
  ProviderAuthExpired,
  ProviderRateLimited,
  ProviderForbidden,
  ProviderNotFound,
  ProviderUnavailable,
]);
