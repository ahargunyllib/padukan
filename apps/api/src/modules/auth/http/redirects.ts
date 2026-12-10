import type { SignInErrorCode } from "@padukan/api";

const HOME = "/";

/**
 * Where to send the person after sign-in. Only a path on this origin is
 * accepted; anything else (an absolute URL, `//host`, `/\host`) becomes `/`,
 * so the sign-in flow cannot be used as an open redirect.
 */
export const returnToPath = (raw: string | undefined): string => {
  if (raw === undefined || !raw.startsWith("/")) {
    return HOME;
  }

  const second = raw.charAt(1);

  if (second === "/" || second === "\\") {
    return HOME;
  }

  return raw;
};

/** The web app reads `signInError` from the URL and explains what went wrong. */
export const errorPath = (code: SignInErrorCode): string =>
  `${HOME}?${new URLSearchParams({ signInError: code }).toString()}`;
