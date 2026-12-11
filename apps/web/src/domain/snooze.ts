import type { PlanDate, Snooze } from "@padukan/domain";
import { DateTime, Option } from "effect";

import { localPlanDate } from "./day-plan.ts";

/** Local midnight of a date, where calendar arithmetic is safe. */
const midnight = (date: PlanDate) => new Date(`${date}T00:00:00`);

const addDays = (date: PlanDate, days: number): PlanDate => {
  const day = midnight(date);
  day.setDate(day.getDate() + days);

  return localPlanDate(day);
};

const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
] as const;

/** The index of the name `word` starts, at least three letters of it. */
const nameIndex = (names: readonly string[], word: string) =>
  word.length < 3 ? -1 : names.findIndex((name) => name.startsWith(word));

/** The first date after `today` that falls on this weekday. */
const nextWeekday = (today: PlanDate, weekday: number): PlanDate => {
  const ahead = (weekday - midnight(today).getDay() + 7) % 7;

  return addDays(today, ahead === 0 ? 7 : ahead);
};

/** A month and day, this year or, once it has passed, next year. */
const nextMonthDay = (
  today: PlanDate,
  month: number,
  day: number
): Option.Option<PlanDate> => {
  const year = midnight(today).getFullYear();

  for (const candidate of [year, year + 1]) {
    const date = new Date(candidate, month, day);

    if (date.getMonth() !== month) {
      return Option.none();
    }

    const planDate = localPlanDate(date);

    if (planDate > today) {
      return Option.some(planDate);
    }
  }

  return Option.none();
};

const isoDate = (text: string): Option.Option<PlanDate> => {
  const groups = /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})$/u.exec(
    text
  )?.groups;

  if (groups === undefined) {
    return Option.none();
  }

  const day = Number(groups.day);
  const date = new Date(Number(groups.year), Number(groups.month) - 1, day);

  return date.getDate() === day
    ? Option.some(localPlanDate(date))
    : Option.none();
};

const relative = (today: PlanDate, words: readonly string[]) => {
  const [first, second, third] = words;
  const [count, unit] = first === "in" ? [second, third] : [first, second];
  const amount = Number(count);

  if (!Number.isInteger(amount) || amount < 1 || amount > 365) {
    return Option.none();
  }

  if (unit !== undefined && /^(?:d|days?)$/u.test(unit)) {
    return Option.some(addDays(today, amount));
  }

  if (unit !== undefined && /^(?:w|wks?|weeks?)$/u.test(unit)) {
    return Option.some(addDays(today, amount * 7));
  }

  return Option.none();
};

const named = (
  today: PlanDate,
  words: readonly string[]
): Option.Option<PlanDate> => {
  const [first, second] = words;

  if (first === undefined) {
    return Option.none();
  }

  if (first === "tomorrow" || first === "tmr") {
    return Option.some(addDays(today, 1));
  }

  if (first === "next" && second !== undefined) {
    return second === "week"
      ? Option.some(nextWeekday(today, 1))
      : named(today, [second]);
  }

  const weekday = nameIndex(WEEKDAYS, first);

  if (weekday !== -1) {
    return Option.some(nextWeekday(today, weekday));
  }

  // "dec 20" or "20 dec".
  const [monthWord, dayWord] = Number.isNaN(Number(first))
    ? [first, second]
    : [second, first];

  const month = nameIndex(MONTHS, monthWord ?? "");
  const day = Number(dayWord);

  return month !== -1 && Number.isInteger(day)
    ? nextMonthDay(today, month, day)
    : Option.none();
};

/**
 * The date a typed text names, when it is after today: "tomorrow", "fri",
 * "next week", "in 3 days", "2w", "dec 20", "20 december" or "2026-12-20".
 */
export const parseSnoozeDate = (
  text: string,
  today: PlanDate
): Option.Option<PlanDate> => {
  const words = text.trim().toLowerCase().replaceAll(",", " ").split(/\s+/u);
  const joined = words.join(" ");

  const date = Option.firstSomeOf([
    isoDate(joined),
    relative(
      today,
      words.flatMap((word) => word.split(/(?<=\d)(?=[a-z])/u))
    ),
    named(today, words),
  ]);

  return Option.filter(date, (value) => value > today);
};

/** When a date Snooze ends: the start of that date where the User is. */
export const startOfDate = (date: PlanDate): DateTime.Utc =>
  DateTime.makeUnsafe(midnight(date));

/** A date as a menu or a row names it, such as "Mon, Dec 14". */
export const shortDateLabel = (date: PlanDate, today: PlanDate): string => {
  const options: Intl.DateTimeFormatOptions = {
    weekday: "short",
    month: "short",
    day: "numeric",
  };

  // Another year's date says which year.
  if (date.slice(0, 4) !== today.slice(0, 4)) {
    options.year = "numeric";
  }

  return midnight(date).toLocaleDateString(undefined, options);
};

/** When a snoozed Issue comes back, as its row says it. */
export const snoozeLabel = (snooze: Snooze, today: PlanDate): string =>
  Option.match(snooze.until, {
    onNone: () => "Until it changes",
    onSome: (until) =>
      `Until ${shortDateLabel(localPlanDate(DateTime.toDateUtc(until)), today)}`,
  });

/** One choice of the Snooze or Remind me menu: a date, or until it changes. */
export interface SnoozeChoice {
  readonly value: string;
  readonly label: string;
  readonly hint?: string;
  readonly pinned?: boolean;
}

/** The `value` of "Until it changes". */
export const UNTIL_CHANGE = "change";

/**
 * The menu of `b` (with `untilChange`) or `⇧B`: a typed date first, then
 * Tomorrow, Next Monday and, for a Snooze, Until it changes. A date's value
 * is its PlanDate.
 */
export const snoozeChoices = (
  today: PlanDate,
  typed: string,
  options: { readonly untilChange: boolean }
): readonly SnoozeChoice[] => {
  const tomorrow = addDays(today, 1);
  const monday = nextWeekday(today, 1);

  const typedDate = Option.filter(
    parseSnoozeDate(typed, today),
    (date) => date !== tomorrow && date !== monday
  );

  return [
    ...Option.match(typedDate, {
      onNone: () => [],
      onSome: (date) => [
        {
          value: date,
          label: shortDateLabel(date, today),
          pinned: true,
        },
      ],
    }),
    {
      value: tomorrow,
      label: "Tomorrow",
      hint: shortDateLabel(tomorrow, today),
    },
    {
      value: monday,
      label: "Next Monday",
      hint: shortDateLabel(monday, today),
    },
    ...(options.untilChange
      ? [{ value: UNTIL_CHANGE, label: "Until it changes" }]
      : []),
  ];
};
