import type { PlanDate, Snooze } from "@padukan/domain";
import { DateTime, Option } from "effect";

import { localPlanDate } from "./day-plan.ts";
import {
  addDays,
  midnight,
  nextWeekday,
  parseTypedDate,
} from "./typed-date.ts";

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
 * is its PlanDate. A typed date that is Tomorrow or Next Monday takes that
 * choice's place, so "tomorrow 9am" still offers Tomorrow.
 */
export const snoozeChoices = (
  today: PlanDate,
  typed: string,
  options: { readonly untilChange: boolean }
): readonly SnoozeChoice[] => {
  const fixed: readonly SnoozeChoice[] = [
    {
      value: addDays(today, 1),
      label: "Tomorrow",
      hint: shortDateLabel(addDays(today, 1), today),
    },
    {
      value: nextWeekday(today, 1),
      label: "Next Monday",
      hint: shortDateLabel(nextWeekday(today, 1), today),
    },
  ];

  const pinned = Option.map(
    parseTypedDate(typed, today),
    (date): SnoozeChoice => ({
      ...(fixed.find((choice) => choice.value === date) ?? {
        value: date,
        label: shortDateLabel(date, today),
      }),
      pinned: true,
    })
  );

  return [
    ...Option.toArray(pinned),
    ...fixed.filter((choice) =>
      Option.match(pinned, {
        onNone: () => true,
        onSome: ({ value }) => value !== choice.value,
      })
    ),
    ...(options.untilChange
      ? [{ value: UNTIL_CHANGE, label: "Until it changes" }]
      : []),
  ];
};
