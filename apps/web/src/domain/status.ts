import type { IssueId, Status, StatusCategory } from "@padukan/domain";

/** How each Status Category is named on screen. */
export const categoryLabels: Record<StatusCategory, string> = {
  backlog: "Backlog",
  todo: "Todo",
  in_progress: "In Progress",
  done: "Done",
  canceled: "Canceled",
};

/** Categories My Issues shows. Done and Canceled leave the list. */
export const isOpenCategory = (category: StatusCategory): boolean =>
  category === "backlog" || category === "todo" || category === "in_progress";

/** The Statuses one Issue's Provider lets it move to. */
export interface IssueStatuses {
  readonly issueId: IssueId;
  readonly statuses: readonly Status[];
}

/** One Issue moving to one of its own Statuses. */
export interface StatusMove {
  readonly issueId: IssueId;
  readonly status: Status;
}

/**
 * A Status that every Issue in a selection can move to: the same name, in
 * the same Status Category. Each Issue moves to its own Provider's Status.
 */
export interface SharedStatus {
  readonly key: string;
  readonly name: string;
  readonly category: StatusCategory;
  readonly moves: readonly StatusMove[];
}

/** Two Statuses are the same when name (any case) and Status Category match. */
export const sharedStatusKey = (status: Status): string =>
  `${status.category}:${status.name.toLowerCase()}`;

/** A Status per key, keeping the first when a Provider repeats a name. */
const byKey = (statuses: readonly Status[]): ReadonlyMap<string, Status> => {
  const map = new Map<string, Status>();

  for (const status of statuses) {
    const key = sharedStatusKey(status);

    if (!map.has(key)) {
      map.set(key, status);
    }
  }

  return map;
};

/**
 * The Statuses every Issue can move to, in the first Issue's order.
 * Padukan never guesses: a Status that one Issue's Provider lacks is left
 * out, so Issues from Providers with nothing in common share nothing.
 */
export const sharedStatuses = (
  options: readonly IssueStatuses[]
): readonly SharedStatus[] => {
  const lists = options.map((option) => ({
    issueId: option.issueId,
    statuses: byKey(option.statuses),
  }));

  const [first] = lists;

  if (first === undefined) {
    return [];
  }

  return [...first.statuses].flatMap(([key, status]) => {
    const moves = lists.flatMap((list) => {
      const match = list.statuses.get(key);

      return match === undefined
        ? []
        : [{ issueId: list.issueId, status: match }];
    });

    return moves.length === lists.length
      ? [{ key, name: status.name, category: status.category, moves }]
      : [];
  });
};
