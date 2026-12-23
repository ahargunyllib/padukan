import { describe, expect, it } from "vite-plus/test";

import { supportOf } from "./push.ts";

describe(supportOf, () => {
  it("lets a browser with Web Push turn Notifications on", () => {
    expect(
      supportOf({ hasPush: true, appleMobile: true, standalone: true })
    ).toBe("supported");
  });

  it("asks an iPhone in Safari to add Padukan to the Home Screen", () => {
    expect(
      supportOf({ hasPush: false, appleMobile: true, standalone: false })
    ).toBe("needsHomeScreen");
  });

  it("says another browser without Web Push can't show Notifications", () => {
    expect(
      supportOf({ hasPush: false, appleMobile: false, standalone: false })
    ).toBe("unsupported");
  });
});
