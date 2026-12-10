import type { SignInErrorCode } from "@padukan/api";
import type { Html } from "effect/ui/html";

const errorText: Record<SignInErrorCode, string> = {
  access_denied: "You cancelled the Google sign-in.",
  state_mismatch:
    "The sign-in took too long or started in another tab. Try again.",
  invalid_code: "Google couldn't confirm the sign-in. Try again.",
  email_not_verified: "Your Google email isn't verified yet.",
  email_taken:
    "This email already belongs to a different Google account in Padukan.",
  not_allowlisted:
    "Padukan is invite-only for now, and this email isn't on the list.",
};

/** The page a signed-out visitor sees. It has no state of its own. */
export const SignIn = <M>(
  h: Html.H<M>,
  options: {
    readonly returnTo: string;
    readonly error: SignInErrorCode | undefined;
  }
) =>
  h.main.class("sign-in").children(
    h.h1.class("sign-in-title").children("Padukan"),
    h.p.children("Your Issues from every tracker, in one keyboard-first list."),
    options.error === undefined
      ? null
      : h.p
          .class("alert")
          .attr("role", "alert")
          .children(errorText[options.error]),
    h.a
      .class("button button-primary")
      .attr(
        "href",
        `/auth/google?${new URLSearchParams({ returnTo: options.returnTo }).toString()}`
      )
      .children("Sign in with Google")
  );
