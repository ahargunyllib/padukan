import { PlanDate } from "@padukan/domain";
import { describe, expect, it } from "vite-plus/test";

import { snoozeChoices } from "./snooze.ts";

// A Friday.
const today = PlanDate.make("2026-12-11");

const values = (typed: string, untilChange: boolean) =>
  snoozeChoices(today, typed, { untilChange }).map((choice) => choice.value);

describe("the Snooze menu", () => {
  it("offers Tomorrow, Next Monday and Until it changes", () => {
    expect(values("", true)).toStrictEqual([
      "2026-12-12",
      "2026-12-14",
      "change",
    ]);
  });

  it("puts a typed date first, pinned, and leaves out Until it changes for Remind me", () => {
    expect(values("dec 20", false)).toStrictEqual([
      "2026-12-20",
      "2026-12-12",
      "2026-12-14",
    ]);
    expect(
      snoozeChoices(today, "dec 20", { untilChange: false })[0]?.pinned
    ).toBeTruthy();
  });

  it("offers Tomorrow for a time tomorrow", () => {
    expect(
      snoozeChoices(today, "tomorrow 9am", { untilChange: true })[0]
    ).toMatchObject({ value: "2026-12-12", label: "Tomorrow", pinned: true });
  });

  it("doesn't repeat Tomorrow when it is typed", () => {
    expect(values("tomorrow", true)).toStrictEqual([
      "2026-12-12",
      "2026-12-14",
      "change",
    ]);
  });
});
