import { PlanDate } from "@padukan/domain";
import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { parseTypedDate } from "./typed-date.ts";

// A Friday.
const today = PlanDate.make("2026-12-11");

const parsed = (text: string, on: PlanDate = today) =>
  Option.getOrNull(parseTypedDate(text, on));

describe("a typed date", () => {
  it.each([
    ["tomorrow", "2026-12-12"],
    ["tmrw", "2026-12-12"],
    ["day after tomorrow", "2026-12-13"],
    ["fri", "2026-12-18"],
    ["Monday", "2026-12-14"],
    ["on thurs", "2026-12-17"],
    ["next week", "2026-12-14"],
    ["next tue", "2026-12-15"],
    ["tue next week", "2026-12-15"],
    ["next week fri", "2026-12-18"],
    ["sunday next week", "2026-12-20"],
    ["this weekend", "2026-12-12"],
    ["next weekend", "2026-12-19"],
    ["end of week", "2026-12-18"],
    ["in 3 days", "2026-12-14"],
    ["2w", "2026-12-25"],
    ["in a week", "2026-12-18"],
    ["two weeks", "2026-12-25"],
    ["a month", "2027-01-11"],
    ["in 2 months", "2027-02-11"],
    ["next month", "2027-01-01"],
    ["end of month", "2026-12-31"],
    ["eom", "2026-12-31"],
    ["dec 20", "2026-12-20"],
    ["20 December", "2026-12-20"],
    ["20th dec", "2026-12-20"],
    ["the 20th", "2026-12-20"],
    ["the 5th", "2027-01-05"],
    ["jan 5", "2027-01-05"],
    ["dec 1", "2027-12-01"],
    ["2026-12-31", "2026-12-31"],
  ])("reads %s as %s", (text, date) => {
    expect(parsed(text)).toBe(date);
  });

  it.each([
    ["tomorrow 9am", "2026-12-12"],
    ["tomorrow at 9:30 pm", "2026-12-12"],
    ["fri 17:00", "2026-12-18"],
    ["next monday morning", "2026-12-14"],
    ["dec 20th at 5pm", "2026-12-20"],
  ])("reads past the time of day in %s", (text, date) => {
    expect(parsed(text)).toBe(date);
  });

  it("keeps the month's last day when the next month is shorter", () => {
    expect(parsed("in a month", PlanDate.make("2027-01-31"))).toBe(
      "2027-02-28"
    );
  });

  it("reads end of month on its last day as the next month's", () => {
    expect(parsed("end of month", PlanDate.make("2026-12-31"))).toBe(
      "2027-01-31"
    );
  });

  it.each([
    "",
    "soon",
    "today",
    "9am",
    "2026-12-11",
    "2026-02-30",
    "feb 30",
    "fr",
    "0 days",
    "in 3 parsecs",
    "the 32nd",
  ])("reads no date after today in %j", (text) => {
    expect(parsed(text)).toBeNull();
  });
});
