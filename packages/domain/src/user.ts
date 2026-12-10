import { Schema } from "effect";

import { Email, Timestamp, Uuidv4 } from "./common";

// User

export const UserId = Uuidv4.pipe(Schema.brand("UserId"));

export type UserId = typeof UserId.Type;

export const GoogleSubject = Schema.NonEmptyString.pipe(
  Schema.brand("GoogleSubject")
).annotate({
  description: "Google's stable identifier for the person (the OIDC sub claim)",
});

export type GoogleSubject = typeof GoogleSubject.Type;

export const User = Schema.Struct({
  id: UserId,
  email: Email,
  name: Schema.NonEmptyString,
  createdAt: Timestamp,
  updatedAt: Timestamp,
});

export type User = typeof User.Type;

// Session

export const SessionId = Uuidv4.pipe(Schema.brand("SessionId"));

export type SessionId = typeof SessionId.Type;

export const SessionToken = Schema.Redacted(Schema.NonEmptyString).pipe(
  Schema.brand("SessionToken")
);

export type SessionToken = typeof SessionToken.Type;

export const SignedSessionToken = Schema.NonEmptyString.pipe(
  Schema.brand("SignedSessionToken")
);

export type SignedSessionToken = typeof SignedSessionToken.Type;

export const Session = Schema.Struct({
  id: SessionId,
  userId: UserId,
  expiresAt: Timestamp,
  createdAt: Timestamp,
  updatedAt: Timestamp,
});

export type Session = typeof Session.Type;

// Errors

export class EmailTaken extends Schema.TaggedError<EmailTaken>()("EmailTaken", {
  email: Email,
}) {}

export class EmailNotAllowlisted extends Schema.TaggedError<EmailNotAllowlisted>()(
  "EmailNotAllowlisted",
  { email: Email }
) {}

export class UserNotFound extends Schema.TaggedError<UserNotFound>()(
  "UserNotFound",
  {}
) {}

export class SessionNotFound extends Schema.TaggedError<SessionNotFound>()(
  "SessionNotFound",
  {}
) {}

export class InvalidSession extends Schema.TaggedError<InvalidSession>()(
  "InvalidSession",
  {}
) {}
