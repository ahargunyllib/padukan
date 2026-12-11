import { Schema } from "effect";

import { Timestamp, Uuidv4 } from "./common";

export const AccessTokenId = Uuidv4.pipe(Schema.brand("AccessTokenId"));

export type AccessTokenId = typeof AccessTokenId.Type;

/** What the User calls an Access Token, such as "Laptop" or "Claude Code". */
export const AccessTokenName = Schema.Trimmed.pipe(
  Schema.check(Schema.isNonEmpty(), Schema.isMaxLength(40))
);

export type AccessTokenName = typeof AccessTokenName.Type;

/**
 * A secret that lets an MCP client act as the User. Padukan keeps only its
 * hash, so the secret is shown once, when the token is created.
 */
export const AccessTokenSecret = Schema.Redacted(Schema.NonEmptyString).pipe(
  Schema.brand("AccessTokenSecret")
);

export type AccessTokenSecret = typeof AccessTokenSecret.Type;

/** An Access Token as the User sees it, without its secret. */
export const AccessToken = Schema.Struct({
  id: AccessTokenId,
  name: AccessTokenName,
  createdAt: Timestamp,
  lastUsedAt: Schema.OptionFromNullOr(Timestamp),
});

export type AccessToken = typeof AccessToken.Type;

export class AccessTokenNotFound extends Schema.TaggedError<AccessTokenNotFound>()(
  "AccessTokenNotFound",
  {},
  { httpApiStatus: 404 }
) {}

/** The secret is unknown or revoked. */
export class InvalidAccessToken extends Schema.TaggedError<InvalidAccessToken>()(
  "InvalidAccessToken",
  {}
) {}
