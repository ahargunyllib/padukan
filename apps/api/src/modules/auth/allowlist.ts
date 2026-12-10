import { EmailNotAllowlisted } from "@padukan/domain";
import type { Email } from "@padukan/domain";
import { Config, Context, Effect, Layer } from "effect";

/**
 * Who may sign in while Padukan is invite-only. Opening up later means
 * widening this list in stages, not removing the check.
 */
export interface AllowlistShape {
  readonly check: (input: {
    readonly email: Email;
  }) => Effect.Effect<void, EmailNotAllowlisted>;
}

export class Allowlist extends Context.Service<Allowlist, AllowlistShape>()(
  "@api/auth/allowlist"
) {}

export interface AllowlistOptions {
  readonly emails: ReadonlySet<string>;
}

const normalize = (email: string) => email.trim().toLowerCase();

export const parse = (raw: string): ReadonlySet<string> =>
  new Set(
    raw
      .split(",")
      .map(normalize)
      .filter((email) => email.length > 0)
  );

export const make = (options: AllowlistOptions) =>
  Allowlist.of({
    check: Effect.fn("allowlist.check")(function* ({ email }) {
      if (!options.emails.has(normalize(email))) {
        yield* new EmailNotAllowlisted({ email });
      }
    }),
  });

export const layerWithOptions = (options: AllowlistOptions) =>
  Layer.succeed(Allowlist, make(options));

// No default: a missing list must lock everyone out, not let everyone in.
export const config: Config.Config<AllowlistOptions> = Config.all({
  emails: Config.String("USER_ALLOWLIST").pipe(Config.map(parse)),
});
