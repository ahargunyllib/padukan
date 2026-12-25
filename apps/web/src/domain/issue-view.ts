import type { Connection, Issue } from "@padukan/domain";
import { StatusCategory } from "@padukan/domain";
import { Effect, Option, Schema } from "effect";

import { providerNames } from "./provider.ts";
import { categoryLabels, isOpenCategory } from "./status.ts";

// Display: how a View lays out its Issues. It belongs to the User, not to
// the URL, so it is the same every time My Issues opens.

/** List: one row per Issue. Board: one column per group, one card per Issue. */
export const Layout = Schema.Literals(["list", "board"]);

export type Layout = typeof Layout.Type;

/** What splits the Issues into groups, which are columns on a Board. */
export const Grouping = Schema.Literals([
  "category",
  "status",
  "priority",
  "connection",
  "source",
  "none",
]);

export type Grouping = typeof Grouping.Type;

/** The order of Issues inside a group. */
export const Ordering = Schema.Literals([
  "status",
  "priority",
  "updated",
  "due",
  "key",
  "title",
]);

export type Ordering = typeof Ordering.Type;

export const Display = Schema.Struct({
  layout: Layout,
  grouping: Grouping,
  ordering: Ordering,
  /**
   * The keys of the groups a List draws as a title only. A Display saved
   * before groups collapsed has none.
   */
  collapsed: Schema.Array(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
});

export type Display = typeof Display.Type;

export const defaultDisplay: Display = {
  layout: "list",
  grouping: "category",
  ordering: "status",
  collapsed: [],
};

export const layoutLabels: Record<Layout, string> = {
  list: "List",
  board: "Board",
};

export const groupingLabels: Record<Grouping, string> = {
  category: "Status Category",
  status: "Status",
  priority: "Priority",
  connection: "Connection",
  source: "Source",
  none: "No grouping",
};

export const orderingLabels: Record<Ordering, string> = {
  status: "Status",
  priority: "Priority",
  updated: "Last updated",
  due: "Due date",
  key: "Key",
  title: "Title",
};

// Priority. Providers that have one use 1 for the most urgent; none is
// "No priority".

const priorityNames = new Map([
  ["1", "Urgent"],
  ["2", "High"],
  ["3", "Medium"],
  ["4", "Low"],
]);

/** An Issue's priority as a filter value: `"1"` to `"4"`, or `"none"`. */
export const priorityValue = (issue: Issue): string =>
  Option.match(issue.priority, {
    onNone: () => "none",
    onSome: String,
  });

export const priorityLabel = (value: string): string =>
  value === "none"
    ? "No priority"
    : (priorityNames.get(value) ?? `Priority ${value}`);

const priorityRank = (issue: Issue) =>
  Option.getOrElse(issue.priority, () => Number.POSITIVE_INFINITY);

// Filters. Each field keeps the Issues that match any of its values; the
// fields and the text all have to match.

export const FilterField = Schema.Literals([
  "read",
  "category",
  "status",
  "priority",
  "connection",
  "source",
]);

export type FilterField = typeof FilterField.Type;

export const filterFieldLabels: Record<FilterField, string> = {
  read: "Read or unread",
  category: "Status Category",
  status: "Status",
  priority: "Priority",
  connection: "Connection",
  source: "Source",
};

export const filterFields = FilterField.literals;

export interface IssueFilters {
  readonly text: string;
  readonly values: Readonly<Record<FilterField, readonly string[]>>;
}

export const noFilters: IssueFilters = {
  text: "",
  values: {
    read: [],
    category: [],
    status: [],
    priority: [],
    connection: [],
    source: [],
  },
};

/** The value an Issue has for a filter field. Status filters by name. */
export const fieldValue = (issue: Issue, field: FilterField): string => {
  switch (field) {
    case "read": {
      return issue.unread ? "unread" : "read";
    }

    case "category": {
      return issue.status.category;
    }

    case "status": {
      return issue.status.name;
    }

    case "priority": {
      return priorityValue(issue);
    }

    case "connection": {
      return issue.connectionId;
    }

    case "source": {
      return issue.sourceId;
    }

    default: {
      return field satisfies never;
    }
  }
};

export const hasFilters = (filters: IssueFilters): boolean =>
  filters.text.trim() !== "" ||
  filterFields.some((field) => filters.values[field].length > 0);

const matchesText = (issue: Issue, text: string) => {
  const words = text.toLowerCase().split(/\s+/u).filter(Boolean);
  const haystack = `${issue.key} ${issue.title}`.toLowerCase();

  return words.every((word) => haystack.includes(word));
};

const isStatusCategory = Schema.is(StatusCategory);

/**
 * Whether a Status Category filter asks for Done or Canceled Issues, which
 * the Worker lists only on request.
 */
export const wantsClosed = (filters: IssueFilters): boolean =>
  filters.values.category.some(
    (value) => isStatusCategory(value) && !isOpenCategory(value)
  );

/**
 * Whether the Issue's Status Category shows: an open one when no Status
 * Category is filtered on, else one of those filtered on. Done and Canceled
 * show only when a filter asks for them.
 */
const categoryShows = (issue: Issue, filters: IssueFilters) =>
  filters.values.category.length === 0
    ? isOpenCategory(issue.status.category)
    : filters.values.category.includes(issue.status.category);

/** The Issues that pass every filter. Done and Canceled only on request. */
export const filterIssues = (
  issues: readonly Issue[],
  filters: IssueFilters
): readonly Issue[] =>
  issues.filter(
    (issue) =>
      categoryShows(issue, filters) &&
      matchesText(issue, filters.text) &&
      filterFields.every((field) => {
        const values = filters.values[field];

        return values.length === 0 || values.includes(fieldValue(issue, field));
      })
  );

/** Adds the value to its field, or takes it out if it is there. */
export const toggleFilter = (
  filters: IssueFilters,
  field: FilterField,
  value: string
): IssueFilters => {
  const values = filters.values[field];

  return {
    ...filters,
    values: {
      ...filters.values,
      [field]: values.includes(value)
        ? values.filter((v) => v !== value)
        : [...values, value],
    },
  };
};

// Names on screen.

/** Most actionable first. Done and Canceled are not "open". */
export const openCategories = [
  "in_progress",
  "todo",
  "backlog",
] as const satisfies readonly StatusCategory[];

/** Done and Canceled, which a View shows only when a filter asks. */
const closedCategories = [
  "done",
  "canceled",
] as const satisfies readonly StatusCategory[];

const categoryOrder = new Map<StatusCategory, number>(
  [...openCategories, ...closedCategories].map((category, index) => [
    category,
    index,
  ])
);

const categoryRank = (category: StatusCategory) =>
  categoryOrder.get(category) ?? categoryOrder.size;

export const connectionLabel = (connection: Connection): string =>
  `${connection.label} · ${providerNames[connection.provider]}`;

/** Names and the User's order of Connections, which every grouping and sort reads. */
export interface ViewContext {
  readonly connections: readonly Connection[];
}

const connectionRanker = (context: ViewContext) => {
  const order = new Map(context.connections.map((c, index) => [c.id, index]));

  return (issue: Issue) => order.get(issue.connectionId) ?? order.size;
};

/** The name of one filter value, such as a Connection's label. */
export const valueLabel = (
  field: FilterField,
  value: string,
  context: ViewContext,
  issues: readonly Issue[]
): string => {
  switch (field) {
    case "read": {
      return value === "unread" ? "Unread" : "Read";
    }

    case "category": {
      return isStatusCategory(value) ? categoryLabels[value] : value;
    }

    case "status": {
      return value;
    }

    case "priority": {
      return priorityLabel(value);
    }

    case "connection": {
      const connection = context.connections.find((c) => c.id === value);

      return connection === undefined
        ? "Disconnected"
        : connectionLabel(connection);
    }

    case "source": {
      return (
        issues.find((issue) => issue.sourceId === value)?.sourceName ?? "Source"
      );
    }

    default: {
      return field satisfies never;
    }
  }
};

// Ordering.

const compareKeys = (x: Issue, y: Issue) =>
  x.key.localeCompare(y.key, undefined, { numeric: true });

const byStatus = (context: ViewContext) => {
  const rank = connectionRanker(context);

  return (x: Issue, y: Issue) =>
    categoryRank(x.status.category) - categoryRank(y.status.category) ||
    rank(x) - rank(y) ||
    x.status.position - y.status.position ||
    compareKeys(x, y);
};

/** Sooner first; an Issue with no due date goes last. */
const compareDue = (x: Issue, y: Issue) => {
  if (Option.isNone(x.dueOn) || Option.isNone(y.dueOn)) {
    return Number(Option.isNone(x.dueOn)) - Number(Option.isNone(y.dueOn));
  }

  return x.dueOn.value.localeCompare(y.dueOn.value);
};

const compareNullsLast = (x: number, y: number) => {
  if (x === y) {
    return 0;
  }

  return x < y ? -1 : 1;
};

/** Sorts a copy. Ties fall back to the Status order, then the key. */
export const sortIssues = (
  issues: readonly Issue[],
  ordering: Ordering,
  context: ViewContext
): readonly Issue[] => {
  const status = byStatus(context);

  switch (ordering) {
    case "status": {
      return issues.toSorted(status);
    }

    case "priority": {
      return issues.toSorted(
        (x, y) =>
          compareNullsLast(priorityRank(x), priorityRank(y)) || status(x, y)
      );
    }

    case "updated": {
      return issues.toSorted(
        (x, y) =>
          y.updatedAt.epochMilliseconds - x.updatedAt.epochMilliseconds ||
          status(x, y)
      );
    }

    case "due": {
      return issues.toSorted((x, y) => compareDue(x, y) || status(x, y));
    }

    case "key": {
      return issues.toSorted(compareKeys);
    }

    case "title": {
      return issues.toSorted(
        (x, y) =>
          x.title.localeCompare(y.title, undefined, { sensitivity: "base" }) ||
          compareKeys(x, y)
      );
    }

    default: {
      return ordering satisfies never;
    }
  }
};

// Grouping.

export interface IssueGroup {
  /** Stable across renders: the key of a section, a column and its page count. */
  readonly key: string;
  readonly label: string;
  /** Draws the group's Status ring, when the group has one Status Category. */
  readonly category: StatusCategory | null;
  readonly issues: readonly Issue[];
  /** Draws the title even in a List without grouping, as Today's Due does. */
  readonly titled?: boolean;
}

/** Where something sorts: numbers first, then a name to break ties. */
interface Rank {
  readonly order: readonly number[];
  readonly name: string;
}

const compareRanks = (x: Rank, y: Rank) => {
  for (
    let index = 0;
    index < Math.max(x.order.length, y.order.length);
    index += 1
  ) {
    const a = x.order[index] ?? 0;
    const b = y.order[index] ?? 0;

    if (a !== b) {
      return compareNullsLast(a, b);
    }
  }

  return x.name.localeCompare(y.name);
};

interface Bucket {
  readonly key: string;
  readonly label: string;
  readonly category: StatusCategory | null;
  readonly rank: Rank;
}

const bucketOf = (
  issue: Issue,
  grouping: Exclude<Grouping, "none">,
  context: ViewContext,
  rankConnection: (issue: Issue) => number
): Bucket => {
  switch (grouping) {
    case "category": {
      return {
        key: issue.status.category,
        label: categoryLabels[issue.status.category],
        category: issue.status.category,
        rank: { order: [categoryRank(issue.status.category)], name: "" },
      };
    }

    case "status": {
      // Statuses with one name share a group across Connections.
      return {
        key: `${issue.status.category}:${issue.status.name}`,
        label: issue.status.name,
        category: issue.status.category,
        rank: {
          order: [categoryRank(issue.status.category), issue.status.position],
          name: issue.status.name,
        },
      };
    }

    case "priority": {
      const value = priorityValue(issue);

      return {
        key: `priority:${value}`,
        label: priorityLabel(value),
        category: null,
        rank: { order: [priorityRank(issue)], name: "" },
      };
    }

    case "connection": {
      return {
        key: issue.connectionId,
        label: valueLabel("connection", issue.connectionId, context, [issue]),
        category: null,
        rank: { order: [rankConnection(issue)], name: "" },
      };
    }

    case "source": {
      return {
        key: issue.sourceId,
        label: issue.sourceName,
        category: null,
        rank: { order: [rankConnection(issue)], name: issue.sourceName },
      };
    }

    default: {
      return grouping satisfies never;
    }
  }
};

/**
 * Splits sorted Issues into groups, in a fixed order per grouping: Status
 * Categories most actionable first, Statuses in the Provider's order,
 * priorities most urgent first, Connections in the order they were made.
 * With `keepEmptyCategories`, every open Status Category has a group even
 * when it is empty, so a Board keeps its columns.
 */
export const groupIssues = (
  issues: readonly Issue[],
  display: Pick<Display, "grouping" | "ordering">,
  context: ViewContext,
  options: { readonly keepEmptyCategories?: boolean } = {}
): readonly IssueGroup[] => {
  const sorted = sortIssues(issues, display.ordering, context);
  const { grouping } = display;

  if (grouping === "none") {
    return sorted.length === 0
      ? []
      : [{ key: "all", label: "All Issues", category: null, issues: sorted }];
  }

  const rankConnection = connectionRanker(context);
  const buckets = new Map<string, { bucket: Bucket; issues: Issue[] }>();

  if (grouping === "category" && options.keepEmptyCategories === true) {
    for (const category of openCategories) {
      buckets.set(category, {
        bucket: {
          key: category,
          label: categoryLabels[category],
          category,
          rank: { order: [categoryRank(category)], name: "" },
        },
        issues: [],
      });
    }
  }

  for (const issue of sorted) {
    const bucket = bucketOf(issue, grouping, context, rankConnection);
    const found = buckets.get(bucket.key);

    if (found === undefined) {
      buckets.set(bucket.key, { bucket, issues: [issue] });
    } else {
      found.issues.push(issue);
    }
  }

  return [...buckets.values()]
    .toSorted((x, y) => compareRanks(x.bucket.rank, y.bucket.rank))
    .map(({ bucket, issues: inBucket }) => ({
      key: bucket.key,
      label: bucket.label,
      category: bucket.category,
      issues: inBucket,
    }));
};

// Collapsing. A List group can fold down to its title, and keys then pass
// over its Issues. A Board keeps every column open.

/** Whether this Display draws collapsed groups as a title only. */
export const collapses = (display: Pick<Display, "layout" | "grouping">) =>
  display.layout === "list" && display.grouping !== "none";

/**
 * The groups the keys reach: a collapsed group keeps its place but has no
 * Issues, so focus and the selection pass over it.
 */
export const reachableGroups = (
  groups: readonly IssueGroup[],
  display: Pick<Display, "layout" | "grouping" | "collapsed">
): readonly IssueGroup[] =>
  collapses(display)
    ? groups.map((group) =>
        display.collapsed.includes(group.key) ? { ...group, issues: [] } : group
      )
    : groups;

/** Collapses an open group, or opens a collapsed one. */
export const toggleCollapsed = (
  collapsed: readonly string[],
  key: string
): readonly string[] =>
  collapsed.includes(key)
    ? collapsed.filter((other) => other !== key)
    : [...collapsed, key];

// Paging. A group draws a page of Issues at a time; moving focus past the
// last drawn one draws it too, so the keyboard never runs into a wall.

export const PAGE_SIZE = 50;

/** How many of a group's Issues to draw. */
export const shownCount = (
  total: number,
  pages: number,
  focusedIndex: number
): number => Math.min(total, Math.max(pages * PAGE_SIZE, focusedIndex + 1));

/**
 * The style that sizes a list's key column to its longest key, in
 * characters, so `padukan-web#142` keeps its number. The CSS clamps it, so
 * one long key can't squeeze the titles.
 */
export const keyWidthStyle = (issues: Iterable<Issue>): string => {
  let longest = 0;

  for (const issue of issues) {
    longest = Math.max(longest, issue.key.length);
  }

  return `--key-width: ${longest}ch`;
};

// Moving focus.

export interface FocusPosition {
  readonly group: number;
  readonly row: number;
}

export const findFocus = (
  groups: readonly IssueGroup[],
  focused: string | null
): FocusPosition | null => {
  for (const [group, { issues }] of groups.entries()) {
    const row = issues.findIndex((issue) => issue.id === focused);

    if (row !== -1) {
      return { group, row };
    }
  }

  const first = groups.findIndex((g) => g.issues.length > 0);

  return first === -1 ? null : { group: first, row: 0 };
};

const at = (groups: readonly IssueGroup[], position: FocusPosition) =>
  groups[position.group]?.issues[position.row] ?? null;

/**
 * The Issue that `j`/`k` (`step` 1 or -1) moves to. A list runs through
 * every group in order; a Board stays inside the focused column.
 */
export const moveVertically = (
  groups: readonly IssueGroup[],
  focused: string | null,
  layout: Layout,
  step: 1 | -1
): Issue | null => {
  const position = findFocus(groups, focused);

  if (position === null) {
    return null;
  }

  if (layout === "board") {
    const column = groups[position.group]?.issues ?? [];
    const row = Math.min(Math.max(position.row + step, 0), column.length - 1);

    return column[row] ?? null;
  }

  const rows = groups.flatMap((group) => group.issues);

  const index = rows.findIndex(
    (issue) => issue.id === at(groups, position)?.id
  );

  return rows[Math.min(Math.max(index + step, 0), rows.length - 1)] ?? null;
};

/**
 * The Issue that `h`/`l` (`step` -1 or 1) moves to on a Board: the nearest
 * column with Issues, at the same height or its last card.
 */
export const moveHorizontally = (
  groups: readonly IssueGroup[],
  focused: string | null,
  step: 1 | -1
): Issue | null => {
  const position = findFocus(groups, focused);

  if (position === null) {
    return null;
  }

  for (
    let group = position.group + step;
    group >= 0 && group < groups.length;
    group += step
  ) {
    const column = groups[group]?.issues ?? [];

    if (column.length > 0) {
      return column[Math.min(position.row, column.length - 1)] ?? null;
    }
  }

  return at(groups, position);
};

/**
 * Where focus goes when Issues leave the View (Done or Canceled, or out of
 * Today): the next row that stays, or the previous one at the end. Focus
 * stays where it is when its own Issue stays.
 */
export const focusAfterLeaving = (
  rows: readonly Issue[],
  focused: Issue["id"],
  leaving: ReadonlySet<Issue["id"]> = new Set([focused])
): Issue["id"] | null => {
  const index = rows.findIndex((issue) => issue.id === focused);

  if (index === -1 || !leaving.has(focused)) {
    return focused;
  }

  const stays = (issue: Issue) => !leaving.has(issue.id);

  return (
    (rows.slice(index + 1).find(stays) ?? rows.slice(0, index).findLast(stays))
      ?.id ?? null
  );
};

// Selecting several Issues, for an Action on all of them at once.

/** The ids from one row to another, both included, in row order. */
const rowsBetween = (
  rows: readonly Issue[],
  from: Issue["id"],
  to: Issue["id"]
): readonly Issue["id"][] => {
  const start = rows.findIndex((issue) => issue.id === from);
  const end = rows.findIndex((issue) => issue.id === to);

  if (start === -1 || end === -1) {
    return end === -1 ? [] : [to];
  }

  return rows
    .slice(Math.min(start, end), Math.max(start, end) + 1)
    .map((issue) => issue.id);
};

/** `x`: selects the Issue, or deselects it when it is selected. */
export const toggleSelected = (
  selected: readonly Issue["id"][],
  id: Issue["id"]
): readonly Issue["id"][] =>
  selected.includes(id)
    ? selected.filter((selectedId) => selectedId !== id)
    : [...selected, id];

/** How much of a group the Selection holds, which its checkbox shows. */
export const groupSelection = (
  selected: readonly Issue["id"][],
  group: readonly Issue["id"][]
): "all" | "some" | "none" => {
  const count = group.filter((id) => selected.includes(id)).length;

  if (count === 0) {
    return "none";
  }

  return count === group.length ? "all" : "some";
};

/**
 * A group's checkbox: selects every Issue in the group, or deselects them
 * all when the group is already all selected.
 */
export const toggleGroup = (
  selected: readonly Issue["id"][],
  group: readonly Issue["id"][]
): readonly Issue["id"][] =>
  groupSelection(selected, group) === "all"
    ? selected.filter((id) => !group.includes(id))
    : [...selected, ...group.filter((id) => !selected.includes(id))];

/**
 * `⇧J`/`⇧K` and a ⇧-click: selects the rows from the anchor (the Issue
 * selected last, or else the focused one) to the new focus. Moving back
 * toward the anchor deselects the rows it leaves.
 */
export const extendSelection = (
  rows: readonly Issue[],
  selection: {
    readonly selected: readonly Issue["id"][];
    readonly anchor: Issue["id"] | null;
  },
  from: Issue["id"],
  to: Issue["id"]
): readonly Issue["id"][] => {
  const anchor = selection.anchor ?? from;
  const before = new Set(rowsBetween(rows, anchor, from));
  const kept = selection.selected.filter((id) => !before.has(id));

  return [
    ...kept,
    ...rowsBetween(rows, anchor, to).filter((id) => !kept.includes(id)),
  ];
};

// The filter menu: every value of every field, with how many Issues have it.

export interface FilterOption {
  readonly field: FilterField;
  readonly value: string;
  readonly label: string;
  /** None for Done and Canceled before a filter asks the Worker for them. */
  readonly count: Option.Option<number>;
}

const optionRank = (
  field: FilterField,
  value: string,
  context: ViewContext,
  issues: readonly Issue[]
): Rank => {
  switch (field) {
    // Unread first.
    case "read": {
      return { order: [value === "unread" ? 0 : 1], name: value };
    }

    case "category": {
      return {
        order: [isStatusCategory(value) ? categoryRank(value) : Infinity],
        name: value,
      };
    }

    case "status": {
      const issue = issues.find((i) => i.status.name === value);

      return {
        order:
          issue === undefined
            ? [Infinity]
            : [categoryRank(issue.status.category), issue.status.position],
        name: value,
      };
    }

    case "priority": {
      return {
        order: [value === "none" ? Infinity : Number(value)],
        name: value,
      };
    }

    case "connection": {
      const index = context.connections.findIndex((c) => c.id === value);

      return { order: [index === -1 ? Infinity : index], name: value };
    }

    case "source": {
      return { order: [], name: valueLabel(field, value, context, issues) };
    }

    default: {
      return field satisfies never;
    }
  }
};

/**
 * The values of the open Issues, and of the Done or Canceled ones a filter
 * asks for, plus any value already filtered on.
 * Status Category also offers Done and Canceled, whose counts are known
 * only once a filter on one of them has loaded them.
 */
export const filterOptions = (
  issues: readonly Issue[],
  filters: IssueFilters,
  context: ViewContext
): readonly FilterOption[] => {
  // Open Issues, plus the Done or Canceled ones a filter asks for.
  const offered = issues.filter(
    (issue) =>
      isOpenCategory(issue.status.category) ||
      filters.values.category.includes(issue.status.category)
  );

  const closedLoaded = wantsClosed(filters);

  return filterFields.flatMap((field) => {
    const counts = new Map<string, Option.Option<number>>();

    // Status Category counts every Issue loaded, filtered on or not. Done
    // and Canceled count only once the Worker has listed them all.
    const counted =
      field === "category"
        ? issues.filter(
            (issue) => closedLoaded || isOpenCategory(issue.status.category)
          )
        : offered;

    for (const issue of counted) {
      const value = fieldValue(issue, field);

      const count = Option.getOrElse(
        counts.get(value) ?? Option.none(),
        () => 0
      );

      counts.set(value, Option.some(count + 1));
    }

    if (field === "category") {
      for (const category of closedCategories) {
        if (!counts.has(category)) {
          counts.set(category, closedLoaded ? Option.some(0) : Option.none());
        }
      }
    }

    for (const value of filters.values[field]) {
      counts.set(value, counts.get(value) ?? Option.some(0));
    }

    return [...counts.entries()]
      .map(([value, count]) => ({
        field,
        value,
        count,
        label: valueLabel(field, value, context, offered),
        rank: optionRank(field, value, context, offered),
      }))
      .toSorted((x, y) => compareRanks(x.rank, y.rank))
      .map(({ rank: _rank, ...option }) => option);
  });
};
