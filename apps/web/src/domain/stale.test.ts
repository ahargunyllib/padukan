import { DateTime, Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { staleText } from "./stale.ts";

describe(staleText, () => {
  it("names the day the Status last changed", () => {
    const since = DateTime.makeUnsafe(new Date(2026, 10, 20, 12));

    expect(staleText({ staleSince: Option.some(since) })).toStrictEqual(
      Option.some(
        `Same Status since ${new Date(2026, 10, 20, 12).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`
      )
    );
  });

  it("says nothing about an Issue that isn't stale", () => {
    expect(staleText({ staleSince: Option.none() })).toStrictEqual(
      Option.none()
    );
  });
});
