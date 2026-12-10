import { Email } from "@padukan/domain";
import { Schema } from "effect";

export class GoogleDenied extends Schema.TaggedError<GoogleDenied>()(
  "GoogleDenied",
  { reason: Schema.String }
) {}

export class InvalidOAuthState extends Schema.TaggedError<InvalidOAuthState>()(
  "InvalidOAuthState",
  {}
) {}

export class InvalidCode extends Schema.TaggedError<InvalidCode>()(
  "InvalidCode",
  {}
) {}

export class InvalidIdToken extends Schema.TaggedError<InvalidIdToken>()(
  "InvalidIdToken",
  {}
) {}

export class GoogleEmailNotVerified extends Schema.TaggedError<GoogleEmailNotVerified>()(
  "GoogleEmailNotVerified",
  { email: Email }
) {}
