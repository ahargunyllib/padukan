import type { SignInErrorCode } from "@padukan/api";
import type { Html } from "effect/ui/html";

const errorText: Record<SignInErrorCode, string> = {
  access_denied: "You cancelled the Google sign-in.",
  state_mismatch:
    "The sign-in took too long or started in another tab. Try again.",
  invalid_code: "Google couldn’t confirm the sign-in. Try again.",
  email_not_verified: "Your Google email isn’t verified yet.",
  email_taken:
    "This email already belongs to a different Google account in Padukan.",
  not_allowlisted:
    "Padukan is invite-only for now, and this email isn’t on the list.",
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
    h.div.class("sign-in-card").children(
      h.h1.class("sign-in-title").children("Padukan"),
      h.p
        .class("sign-in-pitch")
        // A non-breaking hyphen keeps "keyboard-first" on one line.
        .children(
          "Your Issues from every tracker, in one keyboard\u2011first list."
        ),
      h.ul
        .class("sign-in-keys")
        .attr("aria-label", "A few of the shortcuts")
        .children(
          h.li.children(h.kbd.children("j"), h.kbd.children("k"), "move"),
          h.li.children(h.kbd.children("s"), "change Status"),
          h.li.children(h.kbd.children("m"), "comment")
        ),
      options.error === undefined
        ? null
        : h.p
            .class("alert")
            .attr("role", "alert")
            .children(errorText[options.error]),
      // `rel="external"` makes the click a full page load, so the Worker
      // answers `/auth/google`. Without it the router catches the click and
      // shows the app's "Page not found".
      h.a
        .class("button button-primary button-large")
        .attrs({
          href: `/auth/google?${new URLSearchParams({ returnTo: options.returnTo }).toString()}`,
          rel: "external",
        })
        .children("Sign in with Google"),
      h.p.class("sign-in-foot").children("Padukan is invite-only for now.")
    )
  );
