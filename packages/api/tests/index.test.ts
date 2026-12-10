import { describe, expect, it } from "vite-plus/test";

import { Api, AuthApiGroup, SystemApiGroup } from "../src/index.ts";

describe(Api, () => {
  it("exposes the health check at the top level", () => {
    const { system } = Api.groups;
    expect(system.identifier).toBe(SystemApiGroup.identifier);
    expect(system.endpoints.health.path).toBe("/health");
    expect(system.endpoints.health.method).toBe("GET");
  });

  it("puts Google sign-in, the session and sign-out under /auth", () => {
    const { auth } = Api.groups;
    expect(auth.identifier).toBe(AuthApiGroup.identifier);
    expect(auth.endpoints.signInWithGoogle.path).toBe("/auth/google");
    expect(auth.endpoints.signInWithGoogleCallback.path).toBe(
      "/auth/google/callback"
    );
    expect(auth.endpoints.getSession.path).toBe("/auth/session");
    expect(auth.endpoints.signOut.method).toBe("POST");
  });
});
