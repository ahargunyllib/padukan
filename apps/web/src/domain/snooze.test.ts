import { PlanDate } from "@padukan/domain";
import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { parseSnoozeDate, snoozeChoices } from "./snooze.ts";

// A Friday.
const today = PlanDate.make("2026-12-11");

const parsed = (text: string) => Option.getOrNull(parseSnoozeDate(text, today));

const values = (typed: string, untilChange: boolean) =>
  snoozeChoices(today, typed, { untilChange }).map((choice) => choice.value);

describe("a typed Snooze date", () => {
  it.each([
    ["tomorrow", "2026-12-12"],
    ["fri", "2026-12-18"],
    ["Monday", "2026-12-14"],
    ["next week", "2026-12-14"],
    ["next tue", "2026-12-15"],
    ["in 3 days", "2026-12-14"],
    ["2w", "2026-12-25"],
    ["dec 20", "2026-12-20"],
    ["20 December", "2026-12-20"],
    ["jan 5", "2027-01-05"],
    ["dec 1", "2027-12-01"],
    ["2026-12-31", "2026-12-31"],
  ])("reads %s as %s", (text, date) => {
    expect(parsed(text)).toBe(date);
  });

  it.each(["", "soon", "2026-12-11", "2026-02-30", "feb 30", "fr", "0 days"])(
    "reads no date after today in %j",
    (text) => {
      expect(parsed(text)).toBeNull();
    }
  );
});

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

  it("doesn't repeat Tomorrow when it is typed", () => {
    expect(values("tomorrow", true)).toStrictEqual([
      "2026-12-12",
      "2026-12-14",
      "change",
    ]);
  });
});
