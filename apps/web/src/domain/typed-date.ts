import type { PlanDate } from "@padukan/domain";
import { Option } from "effect";

import { localPlanDate } from "./day-plan.ts";

/** Local midnight of a date, where calendar arithmetic is safe. */
export const midnight = (date: PlanDate) => new Date(`${date}T00:00:00`);

export const addDays = (date: PlanDate, days: number): PlanDate => {
  const day = midnight(date);

  day.setDate(day.getDate() + days);

  return localPlanDate(day);
};

/** The same day `months` later, or that month's last day when it is shorter. */
const addMonths = (date: PlanDate, months: number): PlanDate => {
  const day = midnight(date);
  const target = new Date(day.getFullYear(), day.getMonth() + months, 1);

  const last = new Date(
    target.getFullYear(),
    target.getMonth() + 1,
    0
  ).getDate();

  target.setDate(Math.min(day.getDate(), last));

  return localPlanDate(target);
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
export const nextWeekday = (today: PlanDate, weekday: number): PlanDate => {
  const ahead = (weekday - midnight(today).getDay() + 7) % 7;

  return addDays(today, ahead === 0 ? 7 : ahead);
};

/** This weekday in the week after this one, weeks starting on Monday. */
const weekdayNextWeek = (today: PlanDate, weekday: number): PlanDate => {
  const monday = nextWeekday(today, 1);

  return addDays(monday, (weekday + 6) % 7);
};

/** The last day of `date`'s month. */
const endOfMonth = (date: PlanDate): PlanDate => {
  const day = midnight(date);

  return localPlanDate(new Date(day.getFullYear(), day.getMonth() + 1, 0));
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

/** The next date after today that falls on this day of a month. */
const nextDayOfMonth = (
  today: PlanDate,
  day: number
): Option.Option<PlanDate> => {
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    return Option.none();
  }

  const start = midnight(today);

  for (let ahead = 0; ahead < 3; ahead += 1) {
    const date = new Date(start.getFullYear(), start.getMonth() + ahead, day);

    if (date.getDate() === day && localPlanDate(date) > today) {
      return Option.some(localPlanDate(date));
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

const NUMBER_WORDS = new Map([
  ["a", 1],
  ["an", 1],
  ["one", 1],
  ["two", 2],
  ["three", 3],
  ["four", 4],
  ["five", 5],
  ["six", 6],
]);

const relative = (today: PlanDate, words: readonly string[]) => {
  const [first, second, third] = words;
  const [count, unit] = first === "in" ? [second, third] : [first, second];
  const amount = NUMBER_WORDS.get(count ?? "") ?? Number(count);

  if (
    unit === undefined ||
    words.length > (first === "in" ? 3 : 2) ||
    !Number.isInteger(amount) ||
    amount < 1 ||
    amount > 365
  ) {
    return Option.none();
  }

  if (/^(?:d|days?)$/u.test(unit)) {
    return Option.some(addDays(today, amount));
  }

  if (/^(?:w|wks?|weeks?)$/u.test(unit)) {
    return Option.some(addDays(today, amount * 7));
  }

  if (/^(?:mos?|months?)$/u.test(unit) && amount <= 24) {
    return Option.some(addMonths(today, amount));
  }

  return Option.none();
};

const endOfThisMonth = (today: PlanDate) =>
  endOfMonth(today) > today ? endOfMonth(today) : endOfMonth(addDays(today, 1));

const PHRASES = new Map<string, (today: PlanDate) => PlanDate>([
  ["tomorrow", (today) => addDays(today, 1)],
  ["tmr", (today) => addDays(today, 1)],
  ["tmrw", (today) => addDays(today, 1)],
  ["day after tomorrow", (today) => addDays(today, 2)],
  ["next week", (today) => nextWeekday(today, 1)],
  ["weekend", (today) => nextWeekday(today, 6)],
  ["this weekend", (today) => nextWeekday(today, 6)],
  ["next weekend", (today) => addDays(nextWeekday(today, 1), 5)],
  ["end of week", (today) => nextWeekday(today, 5)],
  ["eow", (today) => nextWeekday(today, 5)],
  ["next month", (today) => addDays(endOfMonth(today), 1)],
  ["end of month", endOfThisMonth],
  ["eom", endOfThisMonth],
]);

const named = (
  today: PlanDate,
  words: readonly string[]
): Option.Option<PlanDate> => {
  const [first, second, third] = words;

  if (first === undefined) {
    return Option.none();
  }

  const phrase = PHRASES.get(words.join(" "));

  if (phrase !== undefined) {
    return Option.some(phrase(today));
  }

  // "next tue", "next week tue", "tue next week".
  if (first === "next" && second === "week" && third !== undefined) {
    return weekdayIn(third, (weekday) => weekdayNextWeek(today, weekday));
  }

  if (first === "next" && second !== undefined && third === undefined) {
    return weekdayIn(second, (weekday) => nextWeekday(today, weekday));
  }

  if (second === "next" && third === "week") {
    return weekdayIn(first, (weekday) => weekdayNextWeek(today, weekday));
  }

  if (second === undefined) {
    const weekday = nameIndex(WEEKDAYS, first);

    if (weekday !== -1) {
      return Option.some(nextWeekday(today, weekday));
    }

    // "the 20th", once its "the" and "th" are gone.
    if (/^\d{1,2}$/u.test(first)) {
      return nextDayOfMonth(today, Number(first));
    }
  }

  if (third !== undefined) {
    return Option.none();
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

const weekdayIn = (
  word: string,
  date: (weekday: number) => PlanDate
): Option.Option<PlanDate> => {
  const weekday = nameIndex(WEEKDAYS, word);

  return weekday === -1 ? Option.none() : Option.some(date(weekday));
};

/** A time of day, such as "9am", "9:30", "at 5 pm" or "noon". */
const TIME_WORD =
  /^(?:\d{1,2}(?::\d{2})?(?:am|pm)|\d{1,2}:\d{2}|noon|midnight|morning|afternoon|evening|night|eod)$/u;

/**
 * The words of a typed date with a time of day, "at", "on", "the" and
 * ordinal endings left out: a date names a whole day.
 */
const dateWords = (text: string): readonly string[] => {
  const words = text
    .trim()
    .toLowerCase()
    .replaceAll(/[,.]/gu, " ")
    .split(/\s+/u)
    .filter((word) => word !== "");

  return words
    .filter(
      (word, index) =>
        !(
          TIME_WORD.test(word) ||
          ((word === "am" || word === "pm") &&
            /^\d{1,2}(?::\d{2})?$/u.test(words[index - 1] ?? "")) ||
          ((words[index + 1] === "am" || words[index + 1] === "pm") &&
            /^\d{1,2}(?::\d{2})?$/u.test(word))
        )
    )
    .filter((word) => !["at", "on", "the", "by"].includes(word))
    .map((word) => word.replace(/^(?<day>\d{1,2})(?:st|nd|rd|th)$/u, "$<day>"));
};

/**
 * The date a typed text names, when it is after today. It reads days, such as
 * "tomorrow", "fri", "next tue", "tue next week", "day after tomorrow" and
 * "end of week"; spans, such as "in 3 days", "2w", "a month" and "next
 * month"; and dates, such as "dec 20", "20th december", "the 20th", "end of
 * month" and "2026-12-20". A time of day, as in "tomorrow 9am", is read past:
 * the date names the whole day.
 */
export const parseTypedDate = (
  text: string,
  today: PlanDate
): Option.Option<PlanDate> => {
  const words = dateWords(text);

  const date = Option.firstSomeOf([
    isoDate(words.join(" ")),
    relative(
      today,
      words.flatMap((word) => word.split(/(?<=\d)(?=[a-z])/u))
    ),
    // "in" belongs to a span, as in "in 3 days", and to nothing else.
    named(
      today,
      words.filter((word) => word !== "in")
    ),
  ]);

  return Option.filter(date, (value) => value > today);
};
