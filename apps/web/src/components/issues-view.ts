import type { ListIssuesQuery } from "@padukan/api";
import type { Connection, DayPlan, Issue, Source } from "@padukan/domain";
import {
  Assignee,
  AssignTo,
  DAY_PLAN_LIMIT,
  IssueId,
  PlanDate,
  SourceId,
  Status,
  StatusCategory,
} from "@padukan/domain";
import { Function, Option, Predicate, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import {
  Command,
  Component,
  Head,
  Router,
  Subscription,
  UiSchema,
} from "effect/ui";
import {
  Html,
  HtmlCommand,
  HtmlKeyboard,
  HtmlSubscription,
} from "effect/ui/html";
import { ContextMenu } from "effect/ui/kit";

import { FollowSource } from "#api/follow-source";
import { MarkRead } from "#api/mark-read";
import { GetDayPlan } from "#api/queries/get-day-plan";
import { ListConnections } from "#api/queries/list-connections";
import { ListIssues } from "#api/queries/list-issues";
import { ListSources } from "#api/queries/list-sources";
import { RefreshIssue } from "#api/refresh-issue";
import { SetAssignee } from "#api/set-assignee";
import { SetDayPlan } from "#api/set-day-plan";
import { SetStatus } from "#api/set-status";
import { RemindMe, SnoozeIssues } from "#api/snooze";
import { SyncConnection } from "#api/sync-connection";
import type { IssueLayoutProps, RowClick } from "#components/issue-layouts";
import {
  FocusedIssue,
  IssueBoardView,
  IssueHover,
  IssueListView,
  issueOfRowId,
} from "#components/issue-layouts";
import { IssuePanel } from "#components/issue-panel";
import { IssuePreview } from "#components/issue-preview";
import { SaveViewDialog } from "#components/save-view-dialog";
import { StatusMenu } from "#components/status-menu";
import { WrapUpDialog } from "#components/wrap-up-dialog";
import {
  CopyOnKey,
  CopyText,
  KeyCopy,
  OpenInNewTab,
  RestoreFocus,
} from "#domain/browser";
import type { PlanChange } from "#domain/day-plan";
import {
  carryOver,
  dueIssues,
  leftoverIssues,
  movePlanned,
  planDateLabel,
  plannedIssues,
  togglePlanned,
} from "#domain/day-plan";
import type {
  FilterField,
  FilterOption,
  IssueFilters,
  IssueGroup,
} from "#domain/issue-view";
import {
  collapses,
  connectionLabel,
  Display,
  extendSelection,
  FilterField as FilterFieldSchema,
  filterFieldLabels,
  filterFields,
  filterIssues,
  filterOptions,
  focusAfterLeaving,
  groupIssues,
  Grouping,
  groupingLabels,
  hasFilters,
  keyWidthStyle,
  Layout,
  layoutLabels,
  moveHorizontally,
  moveVertically,
  noFilters,
  Ordering,
  orderingLabels,
  reachableGroups,
  toggleCollapsed,
  toggleFilter,
  groupSelection,
  toggleGroup,
  toggleSelected,
  valueLabel,
  wantsClosed,
} from "#domain/issue-view";
import { providerNames } from "#domain/provider";
import { viewToSave } from "#domain/saved-view";
import type { Shortcut } from "#domain/shortcut";
import { ModKey, shortcuts } from "#domain/shortcut";
import {
  shortDateLabel,
  snoozeChoices,
  snoozeLabel,
  startOfDate,
  UNTIL_CHANGE,
} from "#domain/snooze";
import { isOpenCategory, sharedStatusKey } from "#domain/status";
import { addDays } from "#domain/typed-date";
import { Backdrop } from "#kit/backdrop";
import type { FilterMenuIcon } from "#kit/filter-menu";
import { FilterMenu } from "#kit/filter-menu";
import type { HintEvents, Hint as HintType } from "#kit/hover";
import {
  hoverCooled,
  hoverElapsed,
  hoverEntered,
  Hint,
  hint,
  HINT_DELAY,
  HintPopup,
  Hover,
  hoverSubscriptions,
  HoverPopup,
  hoverLeft,
  noHover,
  withHint,
} from "#kit/hover";
import { Keycaps } from "#kit/keycaps";
import { SelectField } from "#kit/select";
import { AppRoute, IssuesRoute } from "#routes";

/**
 * An Action on the focused Issue, on the selection, or on the View, from a
 * key or the palette. `status`, `assign` and `plan` act on the selection when
 * there is one, else on the focused Issue; the others act on the focused
 * Issue.
 * `plan` adds to today's Day Plan or takes out; `moveUp`, `moveDown` and
 * `carryOver` act in Today only, and so do `planDue`, which adds every due
 * Issue, and `wrapUp`, which opens the end-of-day review. `saveView` asks
 * for a name to save the View's Filter and search under (ADR 0015). `select` adds the focused Issue to the
 * selection or takes it out; `selectGroup` does so for its whole group.
 * `copyLink` copies the Issue's page in its Provider, and `refresh` reads
 * the Issue from its Provider now. `read` marks the targets read, or unread
 * when every one is read already; like `plan`, it acts on the selection.
 * `snooze` opens the Snooze menu, or unsnoozes targets that are all
 * snoozed, and `remind` opens the Remind me menu (ADR 0013).
 */
export const IssueAction = Schema.Literals([
  "select",
  "selectGroup",
  "clearSelection",
  "detail",
  "status",
  "assign",
  "comment",
  "open",
  "copyLink",
  "refresh",
  "read",
  "snooze",
  "remind",
  "plan",
  "moveUp",
  "moveDown",
  "carryOver",
  "planDue",
  "wrapUp",
  "saveView",
  "filter",
  "search",
  "clearFilters",
]);

export type IssueAction = typeof IssueAction.Type;

/** The Actions on the focused Issue (and the targets) that `issueStep` makes. */
const IssueStepAction = Schema.Literals([
  "detail",
  "status",
  "assign",
  "comment",
  "open",
  "copyLink",
  "refresh",
]);

const isIssueStepAction = Schema.is(IssueStepAction);

const isIssueAction = Schema.is(IssueAction);

/**
 * `-` collapses the focused Issue's List group; "Expand all groups" opens
 * every collapsed one.
 */
export const GroupAction = Schema.Literals(["collapseGroup", "expandGroups"]);

type GroupAction = typeof GroupAction.Type;

const isGroupAction = Schema.is(GroupAction);

/** A palette pick for an Issues View. `seq` changes on every pick, so a repeat counts. */
export const IssueRequest = Schema.Struct({
  action: Schema.Union([IssueAction, GroupAction]),
  seq: Schema.Int,
});

/** An Issue to open: the one picked in the palette's search, and its Source. */
const IssueToOpen = Schema.Struct({ issueId: IssueId, sourceId: SourceId });

type IssueToOpen = typeof IssueToOpen.Type;

/**
 * An Issue found in the palette for an Issues View to open. `seq` changes on
 * every pick, so a repeat counts.
 */
export const IssueReveal = Schema.Struct({
  issueId: IssueId,
  sourceId: SourceId,
  seq: Schema.Int,
});

/**
 * A change of Status or assignee, kept for the message that offers Undo or
 * Retry.
 */
const Change = Schema.TaggedUnion({
  Status: { issueId: IssueId, key: Schema.String, from: Status, to: Status },
  Assignee: {
    issueId: IssueId,
    key: Schema.String,
    from: Assignee,
    to: AssignTo,
  },
});

type Change = typeof Change.Type;

type StatusChange = Extract<Change, { readonly _tag: "Status" }>;

type AssigneeChange = Extract<Change, { readonly _tag: "Assignee" }>;

const isAssignTo = Schema.is(AssignTo);

/**
 * The changes of one pick, one Issue or a selection, while their requests
 * are on their way. All of a batch's changes are of one kind. `failed` and
 * `settled` count the answers.
 */
const ChangeBatch = Schema.Struct({
  seq: Schema.Int,
  changes: Schema.Array(Change),
  failed: Schema.Array(IssueId),
  settled: Schema.Int,
});

type ChangeBatch = typeof ChangeBatch.Type;

/** A batch once every answer is in: what moved, and what didn't. */
const Toast = Schema.Struct({
  seq: Schema.Int,
  moved: Schema.Array(Change),
  failed: Schema.Array(Change),
});

type Toast = typeof Toast.Type;

/**
 * A short confirmation that needs no Undo, such as a copied link. It shows
 * while no change toast does, and leaves on its own.
 */
const Flash = Schema.Struct({ seq: Schema.Int, text: Schema.String });

/**
 * What holds a "Moved …" toast on screen: the pointer resting on it, or
 * focus inside it. A hidden page holds it too, which the Model keeps apart.
 */
const ToastHold = Schema.Struct({
  pointer: Schema.Boolean,
  focus: Schema.Boolean,
});

const noToastHold = { pointer: false, focus: false };

/** A failure stays until handled, and offers Retry; a success offers Undo. */
const toastKind = (toast: Toast) =>
  toast.failed.length > 0 ? ("failed" as const) : ("moved" as const);

/** The menus that make the View behind them inert. */
const Menu = Schema.Literals([
  "none",
  "status",
  "assignee",
  "filter",
  "snooze",
  "remind",
  "wrapUp",
  "saveView",
]);

/** The display Select that is open, if any. */
const OpenSelect = Schema.Literals(["none", "grouping", "ordering"]);

export const IssuesViewMessage = UiSchema.TaggedEnum({
  PressedNext: {},
  PressedPrevious: {},
  PressedLeft: {},
  PressedRight: {},
  PressedEscape: {},
  PressedToggleLayout: {},
  PressedExtendNext: {},
  PressedExtendPrevious: {},
  /** `only` acts on one Issue whatever is selected, as the detail panel does. */
  Requested: { action: IssueAction, only: Schema.optionalKey(IssueId) },
  RequestedGroups: { action: GroupAction },
  Revealed: { issueId: IssueId, sourceId: SourceId },
  LoadedIssues: {},
  ClickedRow: { id: IssueId, range: Schema.Boolean, toggle: Schema.Boolean },
  ScrolledToFocus: {},
  MovedFocus: {},
  PickedStatus: {
    moves: Schema.Array(Schema.Struct({ issueId: IssueId, status: Status })),
  },
  PickedAssignee: { value: Schema.String },
  ClosedMenu: {},
  ClosedPanel: {},
  Changed: { seq: Schema.Int, change: Change },
  Failed: { seq: Schema.Int, change: Change },
  PressedUndo: {},
  PressedRetry: {},
  DismissedToast: {},
  /** `⌘C`, which copies selected text first, as the browser would. */
  PressedCopy: {},
  Copied: { key: Schema.String, outcome: KeyCopy },
  Refreshed: { key: Schema.String },
  FailedRefresh: { key: Schema.String, gone: Schema.Boolean },
  DismissedFlash: {},
  TypedSearch: { text: Schema.String },
  PressedLeaveSearch: {},
  ClickedClearSearch: {},
  PickedFilter: { value: Schema.String },
  RemovedFilter: { field: FilterFieldSchema },
  ClickedClearFilters: {},
  PatchedSearch: {},
  PickedLayout: { layout: Layout },
  ToggledSelect: { select: OpenSelect },
  PickedGrouping: { grouping: Grouping },
  PickedOrdering: { ordering: Ordering },
  PressedShowMore: { group: Schema.String },
  ClickedGroup: { group: Schema.String },
  CheckedGroup: { group: Schema.String },
  SavedPlan: {},
  FailedPlan: {},
  MarkedRead: {},
  FailedRead: {},
  TypedSnooze: { text: Schema.String },
  PickedSnooze: { value: Schema.String },
  Snoozed: { text: Schema.String },
  /** The wrap-up moved the unfinished Issues; `text` says where. */
  WrappedUp: { text: Schema.String },
  /** The View is saved under `name`. */
  SavedView: { name: Schema.String },
  FailedSnooze: { full: Schema.Boolean },
  OpenedIssueMenu: { rowId: Schema.NullOr(Schema.String) },
  EnteredHint: { hint: Hint },
  LeftHint: { anchor: Schema.String },
  ElapsedHint: {},
  CooledHint: {},
  EnteredIssue: { target: IssueHover },
  LeftIssue: { anchor: Schema.String },
  ElapsedPreview: {},
  CooledPreview: {},
  PlacedHover: {},
  ClosedIssueMenu: {},
  ClickedFollow: { followed: Schema.Boolean },
  Followed: { followed: Schema.Boolean },
  FailedFollow: {},
  HeldToast: {
    by: Schema.Literals(["pointer", "focus"]),
    held: Schema.Boolean,
  },
  ChangedVisibility: { visible: Schema.Boolean },
});

const Message = IssuesViewMessage;

export const IssuesViewEvents = UiSchema.TaggedEnum({
  ChangedDisplay: { display: Display },
  /** A modal menu opened or closed, so the Shell's sidebar follows. */
  ChangedMenu: { open: Schema.Boolean },
});

/** The event for a change of `menu`, or none when it stays open or closed. */
const menuChange = (from: typeof Menu.Type, to: typeof Menu.Type) =>
  (from === "none") === (to === "none")
    ? []
    : [IssuesViewEvents.ChangedMenu({ open: to !== "none" })];

/** The message a palette pick sends. */
const requestMessage = (action: typeof IssueRequest.Type.action) =>
  isGroupAction(action)
    ? Message.RequestedGroups({ action })
    : Message.Requested({ action });

const SearchInput = Html.ref("IssueSearch", "input");

const AppNavigation = Router.navigable(AppRoute);

/** What a tooltip in the View sends as the pointer comes and goes. */
const hintEvents: HintEvents<typeof IssuesViewMessage.Type> = {
  enter: (item) => Message.EnteredHint({ hint: item }),
  leave: (anchor) => Message.LeftHint({ anchor }),
};

/** How long the pointer rests on an Issue before its preview opens. */
const PREVIEW_DELAY = "700 millis";

// Filters live in the URL, so a filtered View can be bookmarked or linked.

/** The Views that filter and search. Today keeps the plan's own order. */
type FilteredRoute = Exclude<IssuesRoute, { readonly _tag: "Today" }>;

const filteredRoute = (route: IssuesRoute): FilteredRoute | null =>
  route._tag === "Today" ? null : route;

const filtersOf = (route: IssuesRoute, text: string): IssueFilters =>
  route._tag === "Today"
    ? noFilters
    : {
        text,
        values: {
          read: route.search.read ?? [],
          category: route.search.category ?? [],
          status: route.search.status ?? [],
          priority: route.search.priority ?? [],
          connection: route.search.connection ?? [],
          source: route.search.source ?? [],
        },
      };

const orUndefined = (values: readonly string[]) =>
  values.length === 0 ? undefined : values;

const writeFilters = (route: FilteredRoute, filters: IssueFilters) =>
  Router.patchSearch(AppRoute, route, {
    read: orUndefined(filters.values.read),
    category: orUndefined(filters.values.category),
    status: orUndefined(filters.values.status),
    priority: orUndefined(filters.values.priority),
    connection: orUndefined(filters.values.connection),
    source: orUndefined(filters.values.source),
  }).pipe(Command.map(() => Message.PatchedSearch()));

const isFilterField = Schema.is(FilterFieldSchema);

/** A filter menu value is `field:value`; the field never has a colon. */
const splitFilterValue = (
  value: string
): { readonly field: FilterField; readonly value: string } | null => {
  const at = value.indexOf(":");
  const field = value.slice(0, at);

  return at === -1 || !isFilterField(field)
    ? null
    : { field, value: value.slice(at + 1) };
};

const listQuery = (route: FilteredRoute): ListIssuesQuery => {
  switch (route._tag) {
    case "MyIssues": {
      return { view: "mine" };
    }

    case "Unassigned": {
      return { view: "unassigned" };
    }

    case "Snoozed": {
      return { view: "snoozed" };
    }

    case "NeedsReply": {
      return { view: "needsReply" };
    }

    case "Source": {
      return { view: "source", source: route.params.id };
    }

    default: {
      return route satisfies never;
    }
  }
};

/**
 * What the Worker lists for a route. Today reads the Day Plan instead. A
 * filter on Done or Canceled asks for the closed Issues too.
 */
const listArgs = (route: FilteredRoute) => {
  const query = listQuery(route);

  return {
    query: wantsClosed(filtersOf(route, ""))
      ? ({ ...query, closed: "true" } satisfies ListIssuesQuery)
      : query,
  };
};

/** The Source a Source View shows, once Sources have loaded. */
const viewedSource = (
  route: IssuesRoute,
  sources: AsyncResult.AsyncResult<readonly Source[], unknown>
): Source | undefined =>
  route._tag === "Source" && AsyncResult.isSuccess(sources)
    ? sources.value.find((source) => source.id === route.params.id)
    : undefined;

const sourceTitle = (source: Source) =>
  Option.match(source.key, {
    onNone: () => source.name,
    onSome: (key) => `${source.name} (${key})`,
  });

const viewTitle = (route: IssuesRoute, source: Source | undefined) => {
  switch (route._tag) {
    case "MyIssues": {
      return "My Issues";
    }

    case "Unassigned": {
      return "Unassigned";
    }

    case "Source": {
      return source === undefined ? "Source" : sourceTitle(source);
    }

    case "Today": {
      return "Today";
    }

    case "Snoozed": {
      return "Snoozed";
    }

    case "NeedsReply": {
      return "Needs reply";
    }

    default: {
      return route satisfies never;
    }
  }
};

interface ViewData {
  /** Today's Day Plan, once it has loaded. */
  readonly plan: DayPlan | null;
  readonly all: readonly Issue[];
  readonly connections: readonly Connection[];
  readonly filters: IssueFilters;
  /** Every group with its Issues, which the layout draws. */
  readonly drawn: readonly IssueGroup[];
  /** The groups keys reach: a collapsed group has no Issues here. */
  readonly groups: readonly IssueGroup[];
  /** The Issues keys reach, in order. */
  readonly rows: readonly Issue[];
  /** How many Issues pass the filters, collapsed or not. */
  readonly total: number;
}

interface ViewQueries {
  readonly issues: AsyncResult.AsyncResult<readonly Issue[], unknown>;
  readonly connections: AsyncResult.AsyncResult<readonly Connection[], unknown>;
  readonly plan: AsyncResult.AsyncResult<DayPlan, unknown>;
}

/** The key of Today's group of due Issues that aren't planned. */
const DUE_GROUP = "due";

/**
 * Today is a List in the plan's order, and Needs reply one in the Worker's
 * order, newest Comment first, whatever the saved Display says.
 */
const displayOf = (route: IssuesRoute, display: Display): Display =>
  route._tag === "Today" || route._tag === "NeedsReply"
    ? { ...display, layout: "list", grouping: "none" }
    : display;

/** The groups a View draws. Needs reply keeps the Worker's order. */
const drawGroups = (
  route: IssuesRoute,
  issues: readonly Issue[],
  display: Display,
  connections: readonly Connection[]
): readonly IssueGroup[] => {
  if (route._tag !== "NeedsReply") {
    return groupIssues(
      issues,
      display,
      { connections },
      { keepEmptyCategories: display.layout === "board" }
    );
  }

  return issues.length === 0
    ? []
    : [{ key: "all", label: "Needs reply", category: null, issues }];
};

/** Everything a render and an update derive from the queries and the URL. */
const viewData = (
  queries: ViewQueries,
  route: IssuesRoute,
  query: string,
  savedDisplay: Display
): ViewData => {
  const plan = AsyncResult.isSuccess(queries.plan) ? queries.plan.value : null;

  const connections = AsyncResult.isSuccess(queries.connections)
    ? queries.connections.value
    : [];

  // Today lists every planned Issue in the plan's order, Done ones too, so
  // the day's progress shows. Under them, Due offers what is due by today
  // and not planned; `t` plans one and `⇧D` all of them.
  if (route._tag === "Today") {
    const all = plan === null ? [] : plannedIssues(plan);
    const due = plan === null ? [] : dueIssues(plan);

    const groups: readonly IssueGroup[] = [
      ...(all.length === 0
        ? []
        : [{ key: "plan", label: "Today", category: null, issues: all }]),
      ...(due.length === 0
        ? []
        : [
            {
              key: DUE_GROUP,
              label: "Due",
              category: null,
              issues: due,
              titled: true,
            },
          ]),
    ];

    const rows = groups.flatMap((group) => group.issues);

    return {
      plan,
      all,
      connections,
      filters: noFilters,
      drawn: groups,
      groups,
      rows,
      total: rows.length,
    };
  }

  const display = displayOf(route, savedDisplay);

  const listed = AsyncResult.isSuccess(queries.issues)
    ? queries.issues.value
    : [];

  // The Worker lists snoozed Issues only in Snoozed; this keeps `b` in step
  // before the list comes back.
  const all = listed.filter(
    (issue) =>
      ownedInView(route, issue.assignee) &&
      Option.isSome(issue.snooze) === (route._tag === "Snoozed")
  );

  const filters = filtersOf(route, query);

  const drawn = drawGroups(
    route,
    filterIssues(all, filters),
    display,
    connections
  );

  const groups = reachableGroups(drawn, display);

  return {
    plan,
    all,
    connections,
    filters,
    drawn,
    groups,
    rows: groups.flatMap((group) => group.issues),
    total: drawn.reduce((sum, group) => sum + group.issues.length, 0),
  };
};

/** The focused Issue, or the first one when nothing is focused yet. */
const focusedIssue = (data: ViewData, focused: IssueId | null) =>
  data.rows.find((issue) => issue.id === focused) ?? data.rows[0];

/**
 * The groups to collapse after `-` (the focused Issue's group) or "Expand
 * all groups" (none), or `null` when nothing changes.
 */
const requestedCollapse = (
  action: GroupAction,
  data: ViewData,
  focused: IssueId | null,
  display: Display
): readonly string[] | null => {
  if (action === "expandGroups") {
    return display.collapsed.length === 0 ? null : [];
  }

  const issue = focusedIssue(data, focused);

  const group = collapses(display)
    ? data.groups.find((g) => g.issues.some((other) => other.id === issue?.id))
    : undefined;

  return group === undefined ? null : [...display.collapsed, group.key];
};

/**
 * Collapses or opens groups. Focus leaves a group that collapses for the
 * next Issue still in reach, and the group's Issues leave the selection,
 * so no Action acts on an Issue out of sight.
 */
const collapseStep = (
  data: ViewData,
  model: {
    readonly focused: IssueId | null;
    readonly selected: readonly IssueId[];
    readonly anchor: IssueId | null;
  },
  display: Display,
  collapsed: readonly string[]
) => {
  const next = { ...display, collapsed };
  const all = data.drawn.flatMap((group) => group.issues);

  const reached = new Set(
    reachableGroups(data.drawn, next).flatMap((group) =>
      group.issues.map((issue) => issue.id)
    )
  );

  const leaving = new Set(
    all.flatMap((issue) => (reached.has(issue.id) ? [] : [issue.id]))
  );

  const focused = focusedIssue(data, model.focused)?.id ?? null;

  return {
    display: next,
    model: {
      focused:
        focused === null ? null : focusAfterLeaving(all, focused, leaving),
      selected: model.selected.filter((id) => !leaving.has(id)),
      anchor:
        model.anchor !== null && leaving.has(model.anchor)
          ? null
          : model.anchor,
    },
  };
};

/**
 * The selected Issues still in the View, in its order. A selected Issue
 * that leaves, such as one moved to Done, drops out.
 */
const selectedIssues = (
  data: ViewData,
  selected: readonly IssueId[]
): readonly Issue[] => {
  const ids = new Set(selected);

  return data.rows.filter((issue) => ids.has(issue.id));
};

/**
 * What `s` and `t` act on: the selection when there is one, else the
 * focused Issue. `only` names one Issue, whatever is selected.
 */
const targetsOf = (
  data: ViewData,
  model: {
    readonly focused: IssueId | null;
    readonly selected: readonly IssueId[];
  },
  only?: IssueId
): readonly Issue[] => {
  if (only !== undefined) {
    return data.rows.filter((issue) => issue.id === only);
  }

  const selected = selectedIssues(data, model.selected);
  const focused = focusedIssue(data, model.focused);

  if (selected.length > 0) {
    return selected;
  }

  return focused === undefined ? [] : [focused];
};

const SelectionAction = Schema.Literals([
  "select",
  "selectGroup",
  "clearSelection",
]);

/** The Actions that only change the Selection. */
const isSelectionAction = Schema.is(SelectionAction);

/** The group an Issue is in: its section in a List, its column on a Board. */
const groupOf = (data: ViewData, id: IssueId) =>
  data.groups.find((group) => group.issues.some((issue) => issue.id === id));

/** What `x`, `⇧X` and "Clear the selection" change. */
const selectionStep = (
  data: ViewData,
  model: {
    readonly focused: IssueId | null;
    readonly selected: readonly IssueId[];
  },
  action: typeof SelectionAction.Type
) => {
  const issue = focusedIssue(data, model.focused);

  if (action === "clearSelection") {
    return { selected: [], anchor: null };
  }

  if (issue === undefined) {
    return {};
  }

  if (action === "selectGroup") {
    const group = groupOf(data, issue.id)?.issues ?? data.rows;

    return {
      focused: issue.id,
      selected: toggleGroup(
        model.selected,
        group.map((row) => row.id)
      ),
    };
  }

  return {
    focused: issue.id,
    selected: toggleSelected(model.selected, issue.id),
    anchor: issue.id,
  };
};

/** What a Native Issue says when asked for a page it doesn't have. */
const noPageNotice = (key: string, what: string) =>
  `${key} lives only in Padukan, so there’s no ${what}.`;

/** Copies an Issue's link from the palette or the menu, where no text is selected. */
const copyLink = (key: string, url: string) =>
  CopyText.make({ text: url }).pipe(
    Command.map((ok) =>
      Message.Copied({ key, outcome: ok ? "text" : "failed" })
    )
  );

/** Reads the Issue from its Provider; the queries read it again after. */
const refreshIssue = (issue: Issue) =>
  RefreshIssue.make({ params: { id: issue.id } }).pipe(
    Command.match({
      onSuccess: () => Message.Refreshed({ key: issue.key }),
      onFailure: (error) =>
        Message.FailedRefresh({
          key: issue.key,
          gone: Predicate.isTagged(error, "ProviderNotFound"),
        }),
    })
  );

/**
 * What `Enter`, `s`, `a`, `m`, `o`, `r` and "Copy the Issue link" do: each
 * focuses its Issue, then opens the panel, the Status or assignee menu for
 * the targets, the Comment box or a tab, copies the link, or refreshes it.
 */
const issueStep = (
  action: typeof IssueStepAction.Type,
  options: {
    readonly issue: Issue;
    readonly targets: readonly Issue[];
    readonly compose: number;
  }
) => {
  const { issue } = options;
  const focused = { focused: issue.id };

  switch (action) {
    case "detail": {
      return { model: { ...focused, panel: true }, commands: [] };
    }

    case "status": {
      return {
        model: {
          ...focused,
          menu: "status" as const,
          select: "none" as const,
          statusTargets: options.targets.map((target) => target.id),
        },
        commands: [],
      };
    }

    case "assign": {
      return {
        model: {
          ...focused,
          menu: "assignee" as const,
          select: "none" as const,
          assigneeTargets: options.targets.map((target) => target.id),
        },
        commands: [],
      };
    }

    case "comment": {
      return {
        model: { ...focused, panel: true, compose: options.compose + 1 },
        commands: [],
      };
    }

    case "open": {
      // A Native Issue lives only in Padukan, so it has no page to open.
      return Option.match(issue.url, {
        onNone: () => ({
          model: {
            ...focused,
            notice: noPageNotice(issue.key, "other page to open"),
          },
          commands: [],
        }),
        onSome: (url) => ({
          model: focused,
          commands: [OpenInNewTab.make({ url })],
        }),
      });
    }

    case "copyLink": {
      return Option.match(issue.url, {
        onNone: () => ({
          model: {
            ...focused,
            notice: noPageNotice(issue.key, "link to copy"),
          },
          commands: [],
        }),
        onSome: (url) => ({
          model: focused,
          commands: [copyLink(issue.key, url)],
        }),
      });
    }

    case "refresh": {
      return { model: focused, commands: [refreshIssue(issue)] };
    }

    default: {
      return action satisfies never;
    }
  }
};

/** The Status every target is in now, so the menu can highlight it. */
const currentStatusKey = (targets: readonly Issue[]): string | null => {
  const keys = new Set(targets.map((issue) => sharedStatusKey(issue.status)));
  const [only] = keys;

  return keys.size === 1 && only !== undefined ? only : null;
};

const issueCount = (count: number) =>
  count === 1 ? "1 Issue" : `${count} Issues`;

const openIssuesAre = (count: number) =>
  count === 1 ? "1 open Issue is" : `${count} open Issues are`;

const scroll = HtmlCommand.scrollIntoView(
  FocusedIssue,
  () => Message.ScrolledToFocus(),
  { block: "nearest", inline: "nearest" }
);

/**
 * Moves DOM focus to the focused row or card, so a screen reader follows
 * `j`/`k`, then scrolls it into view. Focus itself doesn't scroll, so the
 * page scrolls once. Only a key or a closing menu or panel moves focus: an
 * answer that comes later would take it from wherever the User is.
 */
const focusRow = [
  HtmlCommand.focus(FocusedIssue, () => Message.MovedFocus(), {
    preventScroll: true,
  }),
  scroll,
];

/**
 * Closing a menu gives focus back to what opened it, such as a button, or
 * else to the focused row, since the row the menu opened from may be gone.
 */
const afterMenu = [...focusRow, RestoreFocus.make({})];

/** Whether the View's Issues have loaded: the Day Plan's in Today. */
const issuesLoaded = (queries: ViewQueries, route: IssuesRoute) =>
  route._tag === "Today"
    ? AsyncResult.isSuccess(queries.plan)
    : AsyncResult.isSuccess(queries.issues);

/** Drops the Source View's `issue` param once the View has taken it. */
const dropIssueParam = (route: IssuesRoute) =>
  route._tag === "Source" && route.search.issue !== undefined
    ? [
        Router.patchSearch(AppRoute, route, { issue: undefined }).pipe(
          Command.map(() => Message.PatchedSearch())
        ),
      ]
    : [];

/** The search a View's link carries in `?q=`, as a Saved View's does. */
const searchParam = (route: IssuesRoute): string | undefined =>
  route._tag === "Today" ? undefined : route.search.q;

/** The `issue` param a Source View was opened with, if any. */
const issueParam = (route: IssuesRoute): IssueToOpen | null =>
  route._tag === "Source" && route.search.issue !== undefined
    ? { issueId: route.search.issue, sourceId: route.params.id }
    : null;

/**
 * Opens an Issue found in the palette: focused, with its detail panel open.
 * One in a collapsed group opens the group; one the filters or the search
 * hide clears them and opens every group. One the View doesn't hold opens
 * in its Source's View. Until the Issues load, it waits in `reveal`.
 * `display` is the Display to save, when the groups change.
 */
const revealStep = (
  queries: ViewQueries,
  route: IssuesRoute,
  view: { readonly query: string; readonly display: Display },
  target: IssueToOpen
) => {
  const { issueId, sourceId } = target;

  const unchanged: Display | null = null;

  if (!issuesLoaded(queries, route)) {
    return {
      model: { reveal: target, focused: issueId, panel: true },
      commands: [],
      display: unchanged,
    };
  }

  const opened = {
    reveal: null,
    focused: issueId,
    panel: true,
    compose: 0,
    menu: "none" as const,
    issueMenu: false,
  };

  const data = viewData(queries, route, view.query, view.display);

  if (data.rows.some((issue) => issue.id === issueId)) {
    return { model: opened, commands: [scroll], display: unchanged };
  }

  const collapsedIn = data.drawn.find((group) =>
    group.issues.some((issue) => issue.id === issueId)
  );

  if (collapsedIn !== undefined) {
    return {
      model: opened,
      commands: [scroll],
      display: {
        ...view.display,
        collapsed: view.display.collapsed.filter(
          (key) => key !== collapsedIn.key
        ),
      },
    };
  }

  const filtered = filteredRoute(route);

  if (filtered !== null && data.all.some((issue) => issue.id === issueId)) {
    return {
      model: { ...opened, query: "" },
      commands: [writeFilters(filtered, noFilters), scroll],
      display:
        view.display.collapsed.length === 0
          ? unchanged
          : { ...view.display, collapsed: [] },
    };
  }

  if (route._tag === "Source" && route.params.id === sourceId) {
    return {
      model: {
        reveal: null,
        // A Done or Canceled one may be older than the ones a View lists.
        notice: "That Issue isn’t in this Source’s list anymore.",
      },
      commands: [],
      display: unchanged,
    };
  }

  return {
    model: { reveal: null },
    commands: [
      AppNavigation.Source.push({
        params: { id: sourceId },
        search: { issue: issueId },
      }).pipe(Command.map(() => Message.PatchedSearch())),
    ],
    display: unchanged,
  };
};

/** Asks the Provider for the change. The row already shows it. */
const applyChange = (seq: number, change: Change) => {
  const answered = Command.match({
    onSuccess: () => Message.Changed({ seq, change }),
    onFailure: () => Message.Failed({ seq, change }),
  });

  return change._tag === "Status"
    ? SetStatus.make({
        params: { id: change.issueId },
        payload: { status: change.to },
      }).pipe(answered)
    : SetAssignee.make({
        params: { id: change.issueId },
        payload: { assignee: change.to },
      }).pipe(answered);
};

/**
 * The change that undoes `change`, or `null` when Padukan can't make it:
 * an Issue taken from someone else can't go back to them, because Padukan
 * doesn't know who they are.
 */
const reverse = (change: Change): Change | null => {
  if (change._tag === "Status") {
    return { ...change, from: change.to, to: change.from };
  }

  return change.from === "someone"
    ? null
    : { ...change, from: change.to, to: change.from };
};

/** Undoes every change, or `null` when one of them can't be undone. */
const reverseAll = (changes: readonly Change[]): readonly Change[] | null => {
  const reversed = changes.flatMap((change) => {
    const back = reverse(change);

    return back === null ? [] : [back];
  });

  return reversed.length === changes.length ? reversed : null;
};

/**
 * Where focus goes when Issues leave the View: the next Issue that stays in
 * the focused one's group (its column on a Board), else in the View. Focus
 * stays put when its own Issue stays.
 */
const focusAfter = (
  data: ViewData,
  focused: IssueId,
  leaving: ReadonlySet<IssueId> = new Set([focused])
): IssueId | null => {
  const group = groupOf(data, focused);

  const inGroup =
    group === undefined || group.issues.every((issue) => leaving.has(issue.id))
      ? null
      : focusAfterLeaving(group.issues, focused, leaving);

  return inGroup ?? focusAfterLeaving(data.rows, focused, leaving);
};

/**
 * Whether an Issue with this assignee belongs in the View: My Issues holds
 * the Identity's, Unassigned holds nobody's. The Worker lists them so; this
 * keeps a change made here in step before the list comes back.
 */
const ownedInView = (route: IssuesRoute, assignee: Assignee) => {
  switch (route._tag) {
    case "MyIssues": {
      return assignee === "identity";
    }

    case "Unassigned": {
      return assignee === "nobody";
    }

    case "Source":
    case "Today":
    case "Snoozed":
    case "NeedsReply": {
      return true;
    }

    default: {
      return route satisfies never;
    }
  }
};

/**
 * Whether the Issue stays in the View after the change. Done and Canceled
 * stay while a filter shows them.
 */
const staysInView = (
  route: IssuesRoute,
  filters: IssueFilters,
  change: Change
) =>
  change._tag === "Status"
    ? route._tag === "Today" ||
      isOpenCategory(change.to.category) ||
      filters.values.category.includes(change.to.category)
    : ownedInView(route, change.to);

/**
 * Starts a batch of Status changes: the rows show them at once, focus moves
 * past the Issues that leave, and a request goes out per Issue.
 */
const startBatch = (options: {
  readonly route: IssuesRoute;
  readonly data: ViewData;
  readonly focused: IssueId | null;
  readonly seq: number;
  readonly changes: readonly Change[];
}) => {
  const { changes, seq } = options;

  const leaving = new Set(
    changes
      .filter(
        (change) => !staysInView(options.route, options.data.filters, change)
      )
      .map((change) => change.issueId)
  );

  return {
    model: {
      batchSeq: seq,
      batch: { seq, changes, failed: [], settled: 0 },
      toast: null,
      toastHold: noToastHold,
      focused:
        options.focused === null
          ? null
          : focusAfter(options.data, options.focused, leaving),
    },
    commands: changes.map((change) => applyChange(seq, change)),
  };
};

/**
 * Counts one answer. When it is the batch's last, the batch becomes a
 * toast. An answer to an older batch counts for nothing.
 */
const settle = (
  batch: ChangeBatch | null,
  seq: number,
  change: Change,
  ok: boolean
): {
  readonly batch: ChangeBatch | null;
  readonly toast: Toast | null;
} | null => {
  if (batch === null || batch.seq !== seq) {
    return null;
  }

  const failed = ok ? batch.failed : [...batch.failed, change.issueId];
  const settled = batch.settled + 1;

  if (settled < batch.changes.length) {
    return { batch: { ...batch, failed, settled }, toast: null };
  }

  const failedIds = new Set(failed);

  return {
    batch: null,
    toast: {
      seq,
      moved: batch.changes.filter((c) => !failedIds.has(c.issueId)),
      failed: batch.changes.filter((c) => failedIds.has(c.issueId)),
    },
  };
};

/**
 * What `u` makes the targets: read when any of them is unread, else unread
 * again.
 */
const markUnread = (targets: readonly Issue[]) =>
  !targets.some((issue) => issue.unread);

/** Marks Issues read or unread. The rows change at once. */
/** Marks the targets read or unread: no command when there are none. */
const markReadCommands = (targets: readonly Issue[]) =>
  targets.length === 0
    ? []
    : [
        MarkRead.make({
          payload: {
            issueIds: targets.map((issue) => issue.id),
            unread: markUnread(targets),
          },
        }).pipe(
          Command.match({
            onSuccess: () => Message.MarkedRead(),
            onFailure: () => Message.FailedRead(),
          })
        ),
      ];

const isSnoozed = (issue: Issue) => Option.isSome(issue.snooze);

const isPlanDate = Schema.is(PlanDate);

/** One Issue's key, or how many Issues, for a confirmation. */
const whichIssues = (targets: readonly Issue[]) =>
  targets.length === 1 && targets[0] !== undefined
    ? targets[0].key
    : issueCount(targets.length);

/** Brings snoozed Issues back: `b` on Issues that are all snoozed. */
const unsnoozeCommand = (targets: readonly Issue[]) =>
  SnoozeIssues.make({
    payload: {
      issueIds: targets.map((issue) => issue.id),
      snooze: Option.none(),
    },
  }).pipe(
    Command.match({
      onSuccess: () =>
        Message.Snoozed({ text: `Brought back ${whichIssues(targets)}.` }),
      onFailure: () => Message.FailedSnooze({ full: false }),
    })
  );

/**
 * What a pick in the Snooze or Remind me menu sends: a Snooze until the
 * date (or until it changes), or Remind me on the date.
 */
const snoozeCommand = (options: {
  readonly targets: readonly Issue[];
  readonly date: PlanDate | null;
  readonly remind: boolean;
  readonly today: PlanDate;
}) => {
  const { targets, date, today } = options;
  const issueIds = targets.map((issue) => issue.id);
  const which = whichIssues(targets);

  if (options.remind && date !== null) {
    return RemindMe.make({
      params: { date },
      payload: { issueIds, until: startOfDate(date) },
    }).pipe(
      Command.match({
        onSuccess: () =>
          Message.Snoozed({
            text: `Planned ${which} for ${shortDateLabel(date, today)}.`,
          }),
        onFailure: (error) =>
          Message.FailedSnooze({
            full: Predicate.isTagged(error, "DayPlanFull"),
          }),
      })
    );
  }

  const until = date === null ? Option.none() : Option.some(date);

  return SnoozeIssues.make({
    payload: {
      issueIds,
      snooze: Option.some({ until: Option.map(until, startOfDate) }),
    },
  }).pipe(
    Command.match({
      onSuccess: () =>
        Message.Snoozed({
          text: Option.match(until, {
            onNone: () => `Snoozed ${which} until it changes.`,
            onSome: (day) =>
              `Snoozed ${which} until ${shortDateLabel(day, today)}.`,
          }),
        }),
      onFailure: () => Message.FailedSnooze({ full: false }),
    })
  );
};

/**
 * Snoozed Issues leave every View but Snoozed and Today, and unsnoozed ones
 * leave Snoozed: focus moves past them and the selection drops them.
 */
const leavingStep = (
  route: IssuesRoute,
  data: ViewData,
  model: {
    readonly focused: IssueId | null;
    readonly selected: readonly IssueId[];
  },
  targets: readonly Issue[]
) => {
  const issue = focusedIssue(data, model.focused);

  if (route._tag === "Today" || issue === undefined) {
    return {};
  }

  const leaving = new Set(targets.map((target) => target.id));

  return {
    focused: focusAfter(data, issue.id, leaving),
    selected: model.selected.filter((id) => !leaving.has(id)),
  };
};

/**
 * What `b` and `⇧B` do: open the Snooze or Remind me menu for the targets,
 * or, when `b` finds them all snoozed, bring them back.
 */
const snoozeStep = (
  action: "snooze" | "remind",
  route: IssuesRoute,
  data: ViewData,
  model: {
    readonly focused: IssueId | null;
    readonly selected: readonly IssueId[];
    readonly menu: typeof Menu.Type;
  },
  targets: readonly Issue[]
) => {
  if (targets.length === 0) {
    return { model: {}, commands: [], events: [] };
  }

  if (action === "snooze" && targets.every(isSnoozed)) {
    return {
      model: leavingStep(route, data, model, targets),
      commands: [unsnoozeCommand(targets), scroll],
      events: [],
    };
  }

  return {
    model: {
      menu: action,
      select: "none" as const,
      snoozeTargets: targets.map((target) => target.id),
      snoozeText: "",
    },
    commands: [],
    events: menuChange(model.menu, action),
  };
};

/** The plan holds at most this many, which `t` and `⇧T` say when it is full. */
const fullPlanNotice = `A Day Plan holds at most ${DAY_PLAN_LIMIT} Issues. Take one out first.`;

/** Saves a Day Plan's new order. The plan shows it at once. */
const savePlanCommand = (date: PlanDate, issueIds: readonly IssueId[]) =>
  SetDayPlan.make({ params: { date }, payload: { issueIds } }).pipe(
    Command.match({
      onSuccess: () => Message.SavedPlan(),
      onFailure: () => Message.FailedPlan(),
    })
  );

/** What a change to the Day Plan does: a notice to show and what to save. */
const planSave = (plan: DayPlan, change: PlanChange) => {
  switch (change._tag) {
    case "Unchanged": {
      return { notice: null, commands: [] };
    }

    case "Full": {
      return { notice: fullPlanNotice, commands: [] };
    }

    case "Changed": {
      return {
        notice: null,
        commands: [savePlanCommand(plan.date, change.issueIds)],
      };
    }

    default: {
      return change satisfies never;
    }
  }
};

/** The Day Plan Actions: `t`, and in Today `⌥↑`, `⌥↓`, `⇧T` and `⇧D`. */
const PlanAction = Schema.Literals([
  "plan",
  "moveUp",
  "moveDown",
  "carryOver",
  "planDue",
]);

type PlanAction = typeof PlanAction.Type;

const isPlanAction = Schema.is(PlanAction);

/**
 * What a Day Plan Action changes, and where focus goes, or `null` when it
 * does nothing here: the plan hasn't loaded, nothing is focused, or the
 * Action belongs to Today.
 */
const planStep = (
  route: IssuesRoute,
  data: ViewData,
  focusedId: IssueId | null,
  targets: readonly Issue[],
  action: PlanAction
) => {
  const { plan } = data;
  const inToday = route._tag === "Today";

  if (plan === null) {
    return null;
  }

  if (action === "carryOver" || action === "planDue") {
    const adding =
      action === "carryOver" ? leftoverIssues(plan) : dueIssues(plan);

    return inToday
      ? {
          plan,
          focused: focusedId,
          change: carryOver(
            plan.issueIds,
            adding.map((issue) => issue.id)
          ),
        }
      : null;
  }

  const issue = focusedIssue(data, focusedId);

  if (issue === undefined) {
    return null;
  }

  if (action === "plan") {
    const ids = targets.map((target) => target.id);
    const change = togglePlanned(plan.issueIds, ids);
    // Taken out of Today, the Issues leave the View.
    const leaving = inToday && change._tag === "Changed";

    return {
      plan,
      focused: leaving ? focusAfter(data, issue.id, new Set(ids)) : issue.id,
      change,
    };
  }

  return inToday
    ? {
        plan,
        focused: issue.id,
        change: movePlanned(
          plan.issueIds,
          issue.id,
          action === "moveUp" ? -1 : 1
        ),
      }
    : null;
};

/** Names an Issue's Provider, for "Open in GitHub". */
const providerNameOf = (
  connections: readonly Connection[],
  issue: Issue
): string => {
  const connection = connections.find((c) => c.id === issue.connectionId);

  return connection === undefined
    ? "Provider"
    : providerNames[connection.provider];
};

/** One entry of an Issue's right-click menu: an Action and its key. */
interface IssueMenuItem {
  readonly value: IssueAction;
  readonly label: string;
  readonly shortcut: Shortcut;
  readonly disabled?: boolean;
}

/**
 * What an Issue's right-click menu offers, in groups: the same Actions as
 * the keys, so the pointer reaches each one too.
 */
const issueMenuGroups = (options: {
  readonly route: IssuesRoute;
  readonly data: ViewData;
  readonly issue: Issue;
  readonly providerName: string;
  /** What `s` and `t` act on: the selection, or else this Issue. */
  readonly targets: readonly Issue[];
  readonly selected: readonly Issue[];
}): readonly (readonly IssueMenuItem[])[] => {
  const { data, issue, targets } = options;
  const planned = plannedSet(data);
  const index = data.rows.findIndex((row) => row.id === issue.id);
  const many = targets.length > 1 ? ` ${issueCount(targets.length)}` : "";
  const allPlanned = targets.every((target) => planned.has(target.id));
  const isSelected = options.selected.some((s) => s.id === issue.id);
  const group = groupOf(data, issue.id);

  const groupSelected =
    group !== undefined &&
    groupSelection(
      options.selected.map((s) => s.id),
      group.issues.map((row) => row.id)
    ) === "all";

  // With no grouping, the one group is the whole View.
  const groupName =
    group === undefined || group.key === "all" ? "" : ` in ${group.label}`;

  const plan: IssueMenuItem = {
    value: "plan",
    label: allPlanned ? `Remove${many} from Today` : `Add${many} to Today`,
    shortcut: shortcuts.plan,
  };

  const read: IssueMenuItem = {
    value: "read",
    label: `Mark${many} ${markUnread(targets) ? "unread" : "read"}`,
    shortcut: shortcuts.markRead,
  };

  const snooze: IssueMenuItem = {
    value: "snooze",
    label: targets.every(isSnoozed) ? `Unsnooze${many}` : `Snooze${many}…`,
    shortcut: shortcuts.snooze,
  };

  const remind: IssueMenuItem = {
    value: "remind",
    label: many === "" ? "Remind me…" : `Remind me about${many}…`,
    shortcut: shortcuts.remind,
  };

  return [
    [
      { value: "detail", label: "Open details", shortcut: shortcuts.detail },
      {
        value: "status",
        label: many === "" ? "Change Status…" : `Change Status of${many}…`,
        shortcut: shortcuts.changeStatus,
      },
      {
        value: "assign",
        label: many === "" ? "Change assignee…" : `Change assignee of${many}…`,
        shortcut: shortcuts.assign,
      },
      {
        value: "comment",
        label: "Write a Comment",
        shortcut: shortcuts.comment,
      },
    ],
    options.route._tag === "Today"
      ? [
          plan,
          read,
          snooze,
          remind,
          {
            value: "moveUp",
            label: "Move up",
            shortcut: shortcuts.moveUp,
            disabled: index <= 0,
          },
          {
            value: "moveDown",
            label: "Move down",
            shortcut: shortcuts.moveDown,
            disabled: index === -1 || index >= data.rows.length - 1,
          },
        ]
      : [plan, read, snooze, remind],
    [
      {
        value: "open",
        label: `Open in ${options.providerName}`,
        shortcut: shortcuts.open,
        disabled: Option.isNone(issue.url),
      },
      {
        value: "copyLink",
        label: "Copy link",
        shortcut: shortcuts.copyLink,
        disabled: Option.isNone(issue.url),
      },
      {
        value: "refresh",
        label: `Refresh from ${options.providerName}`,
        shortcut: shortcuts.refresh,
      },
    ],
    [
      {
        value: "select",
        label: isSelected ? "Deselect" : "Select",
        shortcut: shortcuts.select,
      },
      {
        value: "selectGroup",
        label: `${groupSelected ? "Deselect" : "Select"} all${groupName}`,
        shortcut: shortcuts.selectGroup,
      },
      ...(options.selected.length > 0
        ? [
            {
              value: "clearSelection" as const,
              label: "Clear the selection",
              shortcut: shortcuts.clearSelection,
            },
          ]
        : []),
    ],
  ];
};

/**
 * The layout, whose rows and cards open the focused Issue's right-click
 * menu. The menu's items are the View's Actions, picked as their keys are.
 */
const IssueMenuArea = <M>(
  h: Html.H<M>,
  options: {
    readonly layout: Layout;
    readonly layoutProps: Omit<IssueLayoutProps<M>, "menuTrigger">;
    readonly issue: Issue | undefined;
    readonly open: boolean;
    readonly route: IssuesRoute;
    readonly data: ViewData;
    readonly targets: readonly Issue[];
    readonly selected: readonly Issue[];
    readonly mod: ModKey;
    readonly onOpen: (rowId: string | null) => M;
    readonly onClose: M;
    readonly onPick: (action: IssueAction) => M;
  }
) => {
  const { issue } = options;
  const open = options.open && issue !== undefined;

  // Drawn only while open, so a closed menu costs nothing per render.
  const groups = open
    ? issueMenuGroups({
        route: options.route,
        data: options.data,
        issue,
        providerName: providerNameOf(options.data.connections, issue),
        targets: options.targets,
        selected: options.selected,
      })
    : [];

  return ContextMenu(h, {
    key: "issue-menu",
    props: {
      open,
      // Keys act on the focused Issue wherever DOM focus is, and the row
      // shows it with `aria-selected`. Handing DOM focus back to the row
      // would leave a second ring behind once `j` or `k` moves on.
      finalFocus: false,
      items: groups
        .flat()
        .map(({ value, label, disabled }) => ({ value, label, disabled })),
    },
    onEmit: {
      RequestedOpen: ({ triggerId }) => options.onOpen(triggerId),
      RequestedClose: () => options.onClose,
      Picked: ({ value }) =>
        isIssueAction(value) ? options.onPick(value) : undefined,
      Highlighted: Function.constUndefined,
      Settled: Function.constUndefined,
    },
    // Draws no box of its own, so the layout sits where it did.
    view: (menu) => {
      const layoutProps = { ...options.layoutProps, menuTrigger: menu.trigger };

      return h.div.class("issue-menu-area").children(
        options.layout === "board"
          ? IssueBoardView(h, layoutProps)
          : IssueListView(h, layoutProps),
        menu
          .positioner(h.div)
          .class("select-positioner")
          .children(
            menu
              .popup(h.div)
              .class("select-popup issue-menu")
              .attr(
                "aria-label",
                issue === undefined ? "Issue" : `${issue.key} Actions`
              )
              .children(
                groups.flatMap((group, index) => [
                  index === 0
                    ? null
                    : menu
                        .separator(h.div.key(`separator-${index}`))
                        .class("menu-separator"),
                  ...group.map((item) =>
                    menu
                      .item({ element: h.div, value: item.value })
                      .class("select-item")
                      .children(
                        h.span.class("select-item-text").children(item.label),
                        h.span
                          .class("issue-menu-keys")
                          .children(Keycaps(h, item.shortcut.keys, options.mod))
                      )
                  ),
                ])
              )
          )
      );
    },
  });
};

/** The tooltip and the Issue preview the pointer rests on, if any. */
const isStatusCategory = Schema.is(StatusCategory);

/** The ring or bars a filter value shows, drawn as in the Issue rows. */
const filterIcon = (
  option: FilterOption,
  issues: readonly Issue[]
): FilterMenuIcon | undefined => {
  switch (option.field) {
    case "category": {
      return isStatusCategory(option.value)
        ? { _tag: "Status", category: option.value }
        : undefined;
    }

    case "status": {
      const category = issues.find(
        (issue) => issue.status.name === option.value
      )?.status.category;

      return category === undefined ? undefined : { _tag: "Status", category };
    }

    case "priority": {
      return { _tag: "Priority", priority: option.value };
    }

    case "read":
    case "connection":
    case "source": {
      return undefined;
    }

    default: {
      return option.field satisfies never;
    }
  }
};

const hoverLayer = (
  h: Html.H<typeof IssuesViewMessage.Type>,
  options: {
    readonly hint: HintType | null;
    /** Whether the tooltip showed at once, so it skips its fade in. */
    readonly hintWarm: boolean;
    readonly preview: IssueHover | null;
    readonly issues: readonly Issue[];
    readonly menuOpen: typeof Menu.Type;
    readonly issueMenu: boolean;
    readonly panelOpen: boolean;
    readonly focused: Issue | undefined;
    readonly labelOf: (issue: Issue) => string;
    readonly planned: (issue: Issue) => boolean;
    readonly mod: ModKey;
  }
) => {
  // A menu covers the View.
  if (options.menuOpen !== "none" || options.issueMenu) {
    return [];
  }

  const target = options.preview;
  // The panel already shows its Issue.
  const inPanel = options.panelOpen ? options.focused?.id : undefined;

  const issue =
    target === null || target.issueId === inPanel
      ? undefined
      : options.issues.find((i) => i.id === target.issueId);

  return [
    HintPopup(
      h,
      options.hint,
      options.mod,
      Message.PlacedHover(),
      options.hintWarm
    ),
    target === null || issue === undefined
      ? null
      : HoverPopup(h, {
          anchor: target.anchor,
          side: target.side,
          align: "start",
          className: "hover-card",
          onPlaced: Message.PlacedHover(),
        }).children(
          IssuePreview(h, {
            key: issue.id,
            props: {
              issue,
              label: options.labelOf(issue),
              planned: options.planned(issue),
              // Its keys act on the focused Issue, so only that one lists them.
              focused: issue.id === options.focused?.id,
            },
          })
        ),
  ];
};

/** Placeholder rows in the list's real shape, so nothing jumps when it loads. */
const skeleton = <M>(h: Html.H<M>) =>
  h.ul
    .class("issue-list")
    .attr("aria-busy", "true")
    .attr("aria-label", "Loading Issues")
    .children(
      h.li
        .key("title")
        .class("issue-group-title skeleton")
        .attr("aria-hidden", "true")
        .children(
          h.span.class("status-icon"),
          h.span.class("skeleton-bar").attr("style", "width: 72px")
        ),
      [62, 48, 71, 40, 55, 66].map((width, index) =>
        h.li
          .key(String(index))
          .class("issue-row skeleton")
          .attr("aria-hidden", "true")
          .children(
            h.span,
            h.span.class("status-icon"),
            h.span.class("skeleton-bar").attr("style", "width: 44px"),
            h.span.class("skeleton-bar").attr("style", `width: ${width}%`)
          )
      )
    );

/** Placeholder cards per column, in the Board's real shape. */
const boardSkeletonColumns = [
  [70, 52, 64],
  [58, 76],
  [66, 48, 60],
  [54, 72],
];

/** Placeholder columns and cards while a Board loads, so nothing jumps. */
const boardSkeleton = <M>(h: Html.H<M>) =>
  h.div
    .class("board")
    .attrs({
      role: "group",
      "aria-busy": "true",
      "aria-label": "Loading Issues",
    })
    .children(
      boardSkeletonColumns.map((cards, column) =>
        h.section
          .key(String(column))
          .class("board-column skeleton")
          .attr("aria-hidden", "true")
          .children(
            h.div
              .class("board-column-title")
              .children(
                h.span.class("status-icon"),
                h.span.class("skeleton-bar").attr("style", "width: 72px")
              ),
            h.div.class("board-cards").children(
              cards.map((width, index) =>
                h.div
                  .key(String(index))
                  .class("board-card")
                  .children(
                    h.span.class("skeleton-bar").attr("style", "width: 44px"),
                    h.span
                      .class("skeleton-bar")
                      .attr("style", `width: ${width}%`),
                    h.span.class("skeleton-bar").attr("style", "width: 36%")
                  )
              )
            )
          )
      )
    );

/** How long "Moved …" stays: long enough to read it and press Undo. */
const TOAST_FOR = "8 seconds";

/** How long a confirmation such as "Copied …" stays. */
const FLASH_FOR = "3 seconds";

/** The Status the changes moved to, when they all moved to the same one. */
const sharedTarget = (changes: readonly StatusChange[]) => {
  const names = new Set(changes.map((change) => change.to.name));
  const [name] = names;

  return names.size === 1 ? name : undefined;
};

const movedStatusText = (changes: readonly StatusChange[]) => {
  const [first] = changes;
  const to = sharedTarget(changes);

  if (first === undefined) {
    return "";
  }

  const what = changes.length === 1 ? first.key : issueCount(changes.length);

  return to === undefined ? `Moved ${what} back.` : `Moved ${what} to ${to}.`;
};

const failedStatusText = (changes: readonly StatusChange[]) => {
  const [first] = changes;
  const to = sharedTarget(changes);

  if (first === undefined) {
    return "";
  }

  if (changes.length === 1) {
    return `Couldn’t move ${first.key} to ${first.to.name}. It is back in ${first.from.name}.`;
  }

  const what = issueCount(changes.length);

  return to === undefined
    ? `Couldn’t move ${what}. They are back where they were.`
    : `Couldn’t move ${what} to ${to}. They are back where they were.`;
};

/** Where the changes put the assignee, when they all put it in one place. */
const sharedAssignee = (changes: readonly AssigneeChange[]) => {
  const targets = new Set(changes.map((change) => change.to));
  const [to] = targets;

  return targets.size === 1 ? to : undefined;
};

const movedAssigneeText = (changes: readonly AssigneeChange[]) => {
  const [first] = changes;

  if (first === undefined) {
    return "";
  }

  const what = changes.length === 1 ? first.key : issueCount(changes.length);

  const to = sharedAssignee(changes);

  if (to === "identity") {
    return `Assigned ${what} to you.`;
  }

  return to === "nobody"
    ? `Unassigned ${what}.`
    : `Changed the assignee of ${what}.`;
};

const failedAssigneeText = (changes: readonly AssigneeChange[]) => {
  const [first] = changes;

  if (first === undefined) {
    return "";
  }

  const one = changes.length === 1;
  const what = one ? first.key : issueCount(changes.length);

  const back = one
    ? "Its assignee is back as it was."
    : "They are back as they were.";

  const to = sharedAssignee(changes);

  if (to === "identity") {
    return `Couldn’t assign ${what} to you. ${back}`;
  }

  return to === "nobody"
    ? `Couldn’t unassign ${what}. ${back}`
    : `Couldn’t change the assignee of ${what}. ${back}`;
};

const statusChanges = (changes: readonly Change[]) =>
  changes.filter((change): change is StatusChange => change._tag === "Status");

const assigneeChanges = (changes: readonly Change[]) =>
  changes.filter(
    (change): change is AssigneeChange => change._tag === "Assignee"
  );

const toastText = (toast: Toast) =>
  [
    movedStatusText(statusChanges(toast.moved)),
    movedAssigneeText(assigneeChanges(toast.moved)),
    failedStatusText(statusChanges(toast.failed)),
    failedAssigneeText(assigneeChanges(toast.failed)),
  ]
    .filter((text) => text !== "")
    .join(" ");

/**
 * A failure offers Retry. A success offers Undo, unless one of its changes
 * took an Issue from someone else, which Padukan can't give back.
 */
const toastAction = (toast: Toast | null) => {
  if (toast === null) {
    return null;
  }

  if (toastKind(toast) === "failed") {
    return { label: "Retry", message: Message.PressedRetry() };
  }

  return reverseAll(toast.moved) === null
    ? null
    : { label: "Undo", message: Message.PressedUndo() };
};

/**
 * The message at the bottom: a change's toast with Undo or Retry, else a
 * short confirmation such as "Copied …". Screen readers hear it through
 * `announcements`, so the toast itself is no live region. The pointer on a
 * change's toast or focus in it holds it on screen.
 */
const toastLayer = (
  h: Html.H<typeof IssuesViewMessage.Type>,
  toast: Toast | null,
  flash: typeof Flash.Type | null,
  mod: ModKey
) => {
  if (toast === null) {
    return flash === null
      ? null
      : h.div
          .class("toast")
          .attr("data-kind", "moved")
          .children(
            h.span.class("toast-text").children(flash.text),
            h.button
              .class("button button-quiet")
              .attr("type", "button")
              .on("click", Message.DismissedFlash())
              .children("Dismiss")
          );
  }

  const action = toastAction(toast);

  return h.div
    .class("toast")
    .attr("data-kind", toastKind(toast))
    .on("pointerenter", Message.HeldToast({ by: "pointer", held: true }))
    .on("pointerleave", Message.HeldToast({ by: "pointer", held: false }))
    .on("focusin", ({ within }) =>
      within ? undefined : Message.HeldToast({ by: "focus", held: true })
    )
    .on("focusout", ({ within }) =>
      within ? undefined : Message.HeldToast({ by: "focus", held: false })
    )
    .children(
      h.span.class("toast-text").children(toastText(toast)),
      action === null
        ? null
        : h.button
            .class("button button-quiet toast-action")
            .attr("type", "button")
            .on("click", action.message)
            .children(action.label, Keycaps(h, shortcuts.undo.keys, mod)),
      h.button
        .class("button button-quiet")
        .attr("type", "button")
        .on("click", Message.DismissedToast())
        .children("Dismiss")
    );
};

/**
 * The View's live regions, always in the page so a screen reader hears
 * each new text: a polite one for confirmations, and an assertive one for
 * failures and notices. Each text is keyed, so the same words said again
 * are heard again.
 */
const announcements = <M>(
  h: Html.H<M>,
  options: {
    readonly toast: Toast | null;
    readonly flash: typeof Flash.Type | null;
    readonly notice: string | null;
    /** How many Issues are selected, which the selection bar shows. */
    readonly selected: number;
  }
) => {
  const { toast, flash, notice, selected } = options;
  const failed = toast !== null && toastKind(toast) === "failed";

  const toastSaid =
    toast === null
      ? null
      : h.span.key(`toast-${toast.seq}`).children(toastText(toast));

  // The confirmation shows only while no change toast does.
  const flashSaid =
    flash === null
      ? null
      : h.span.key(`flash-${flash.seq}`).children(flash.text);

  return [
    h.div
      .key("announce-polite")
      .class("visually-hidden")
      .attr("role", "status")
      .children(
        failed ? null : (toastSaid ?? flashSaid),
        selected === 0
          ? null
          : h.span.key("selected").children(`${selected} selected`)
      ),
    h.div
      .key("announce-alert")
      .class("visually-hidden")
      .attr("role", "alert")
      .children(
        failed ? toastSaid : null,
        notice === null ? null : h.span.key("notice").children(notice)
      ),
  ];
};

/** The two choices of the assignee menu, in the order `1` and `2` pick. */
const assigneeOptions = [
  { value: "identity", label: "Assign to me" },
  { value: "nobody", label: "Unassign" },
] as const;

/**
 * The assignee menu for the targets: Assign to me or Unassign. Someone
 * else's Issue opens on "Assign to me".
 */
const assigneeMenu = (
  h: Html.H<typeof IssuesViewMessage.Type>,
  targets: readonly IssueId[],
  rows: readonly Issue[]
) =>
  targets.length === 0
    ? null
    : Backdrop(
        h,
        Message.ClosedMenu(),
        FilterMenu(h, {
          key: `assignee-${targets.join(",")}`,
          props: {
            label:
              targets.length === 1
                ? "Change assignee"
                : `Change assignee of ${issueCount(targets.length)}`,
            placeholder: "Assign to…",
            items: assigneeOptions,
            selected: currentAssignee(
              rows.filter((issue) => targets.includes(issue.id))
            ),
            emptyText: "No choice matches.",
          },
          onEmit: {
            Picked: ({ value }) => Message.PickedAssignee({ value }),
            Closed: () => Message.ClosedMenu(),
            // Only the palette looks items up as it filters.
            Filtered: Function.constUndefined,
          },
        })
      );

/**
 * The Snooze menu (`b`) or the Remind me menu (`⇧B`) for the targets:
 * Tomorrow, Next Monday, a typed date and, for a Snooze, Until it changes.
 */
const snoozeMenu = (
  h: Html.H<typeof IssuesViewMessage.Type>,
  options: {
    readonly menu: typeof Menu.Type;
    readonly targets: readonly IssueId[];
    readonly typed: string;
    readonly today: PlanDate;
  }
) => {
  if (options.menu !== "snooze" && options.menu !== "remind") {
    return null;
  }

  const remind = options.menu === "remind";

  const many =
    options.targets.length === 1
      ? ""
      : ` ${issueCount(options.targets.length)}`;

  return Backdrop(
    h,
    Message.ClosedMenu(),
    FilterMenu(h, {
      key: `${remind ? "remind" : "snooze"}-${options.targets.join(",")}`,
      props: {
        label: remind
          ? `Remind me about${many || " this Issue"} on…`
          : `Snooze${many} until…`,
        placeholder: "Type a date, such as tomorrow, next fri or dec 20",
        items: snoozeChoices(options.today, options.typed, {
          untilChange: !remind,
        }),
        selected: null,
        emptyText: "That isn't a date after today.",
      },
      onEmit: {
        Picked: ({ value }) => Message.PickedSnooze({ value }),
        Closed: () => Message.ClosedMenu(),
        Filtered: ({ filter }) => Message.TypedSnooze({ text: filter }),
      },
    })
  );
};

/** The choice every target has now, so the menu can highlight it. */
const currentAssignee = (targets: readonly Issue[]): AssignTo | null => {
  const assignees = new Set(targets.map((issue) => issue.assignee));
  const [only] = assignees;

  return assignees.size === 1 && only !== undefined && only !== "someone"
    ? only
    : null;
};

/**
 * Over the list while Issues are selected: how many, and what `s`, `a`, `t`
 * and `Esc` do to them.
 */
const selectionBar = <M>(
  h: Html.H<M>,
  options: {
    readonly count: number;
    readonly allPlanned: boolean;
    readonly mod: ModKey;
    readonly onRequest: (action: IssueAction) => M;
  }
) => {
  // Short labels keep the bar on one row; the accessible name says it all.
  const button = (
    label: string,
    name: string,
    action: IssueAction,
    keys: readonly string[]
  ) =>
    h.button
      .key(action)
      .class("button button-quiet")
      .attrs({ type: "button", "aria-label": name })
      .on("click", options.onRequest(action))
      .children(label, Keycaps(h, keys, options.mod));

  return h.div
    .class("selection-bar")
    .attrs({ role: "toolbar", "aria-label": "Selected Issues" })
    .children(
      // `announcements` says the count; this span only shows it.
      h.span.class("selection-count").children(`${options.count} selected`),
      button(
        "Status",
        "Change Status of the selected Issues",
        "status",
        shortcuts.changeStatus.keys
      ),
      button(
        "Assignee",
        "Change the assignee of the selected Issues",
        "assign",
        shortcuts.assign.keys
      ),
      options.allPlanned
        ? button(
            "Remove from Today",
            "Remove the selected Issues from Today",
            "plan",
            shortcuts.plan.keys
          )
        : button(
            "Today",
            "Add the selected Issues to Today",
            "plan",
            shortcuts.plan.keys
          ),
      button(
        "Clear",
        "Clear the Selection",
        "clearSelection",
        shortcuts.clearSelection.keys
      )
    );
};

/** Keys the search box hears: `Esc`, `Enter` and `↓` hand the keys back to the list. */
const searchKeys = HtmlKeyboard.shortcuts([
  { key: "Escape", message: Message.PressedLeaveSearch(), whileTyping: true },
  { key: "Enter", message: Message.PressedLeaveSearch(), whileTyping: true },
  {
    key: "ArrowDown",
    message: Message.PressedLeaveSearch(),
    whileTyping: true,
  },
]);

const groupingOptions = Grouping.literals.map((value) => ({
  value,
  label: groupingLabels[value],
}));

const orderingOptions = Ordering.literals.map((value) => ({
  value,
  label: orderingLabels[value],
}));

const isGrouping = Schema.is(Grouping);
const isOrdering = Schema.is(Ordering);

const followedIn = (
  sources: AsyncResult.AsyncResult<readonly Source[], unknown>
) =>
  AsyncResult.isSuccess(sources)
    ? sources.value.filter((source) => source.followed).length
    : 0;

/** Follow or Unfollow, in a Source View's header. */
const followButton = <M>(
  h: Html.H<M>,
  source: Source | undefined,
  following: boolean,
  onToggle: (followed: boolean) => M,
  onHint: HintEvents<M>
) =>
  source === undefined
    ? null
    : withHint(
        h.button.class("button button-quiet follow-button").attrs({
          type: "button",
          "aria-busy": following ? "true" : undefined,
        }),
        hint(
          "hint-follow",
          source.followed
            ? "Show only your Issues from this Source"
            : "Show everyone’s open Issues from this Source"
        ),
        onHint
      )
        .on("click", onToggle(!source.followed))
        .children(source.followed ? "Unfollow" : "Follow");

/** Above the toolbar: why a Source View is short, and a failed follow. */
const viewNotes = <M>(
  h: Html.H<M>,
  source: Source | undefined,
  notice: string | null
) => [
  source !== undefined && !source.followed
    ? h.p
        .class("view-banner")
        .children(
          `You don’t follow ${source.name}, so only its Issues assigned to you show here. Follow it to see everyone’s.`
        )
    : null,
  // `announcements` says the notice to screen readers.
  notice === null ? null : h.p.class("alert view-note").children(notice),
];

/**
 * In Today: the unfinished Issues of the last Day Plan, offered to carry
 * over with `⇧T`.
 */
const leftoverOffer = <M>(
  h: Html.H<M>,
  plan: DayPlan | null,
  labelOf: (issue: Issue) => string,
  mod: ModKey,
  onCarryOver: M
) => {
  if (plan === null || Option.isNone(plan.leftover)) {
    return null;
  }

  const issues = leftoverIssues(plan);

  if (issues.length === 0) {
    return null;
  }

  const count =
    issues.length === 1
      ? "1 unfinished Issue"
      : `${issues.length} unfinished Issues`;

  return h.section
    .class("leftover")
    .attr("aria-label", "Left over from the last Day Plan")
    .children(
      h.div.class("leftover-header").children(
        h.p
          .class("leftover-text")
          .children(
            `${count} left over from ${planDateLabel(plan.leftover.value.date)}.`
          ),
        h.button
          // The leftovers box's main action, so it isn't quiet.
          .class("button")
          .attr("type", "button")
          .on("click", onCarryOver)
          .children("Carry over", Keycaps(h, shortcuts.carryOver.keys, mod))
      ),
      h.ul
        .class("leftover-list")
        .attr("style", keyWidthStyle(issues))
        .children(
          issues.map((issue) =>
            h.li
              .key(issue.id)
              .class("leftover-item")
              .attr("data-category", issue.status.category)
              .children(
                h.span.class("status-icon").attr("aria-hidden", "true"),
                h.span.class("issue-key").children(issue.key),
                h.span.class("issue-title").children(issue.title),
                h.span.class("issue-connection").children(labelOf(issue))
              )
          )
        )
    );
};

/**
 * After the filter chips: "Clear filters" and, where the View can be saved,
 * "Save View" (ADR 0015).
 */
const filterActions = (
  h: Html.H<typeof IssuesViewMessage.Type>,
  saveable: boolean,
  filtered: boolean
) => [
  filtered
    ? h.button
        .class("link-button")
        .attr("type", "button")
        .on("click", Message.ClickedClearFilters())
        .children("Clear filters")
    : null,
  saveable
    ? h.button
        .class("link-button")
        .attrs({ type: "button", "aria-haspopup": "dialog" })
        .on("click", Message.Requested({ action: "saveView" }))
        .children("Save View")
    : null,
];

/** The Save View dialog, while it is open. */
const saveViewOverlay = (
  h: Html.H<typeof IssuesViewMessage.Type>,
  options: {
    readonly menu: typeof Menu.Type;
    readonly route: IssuesRoute;
    readonly query: string;
    readonly title: string;
  }
) => {
  const view =
    options.menu === "saveView"
      ? viewToSave(options.route, options.query)
      : null;

  if (view === null) {
    return null;
  }

  return Backdrop(
    h,
    undefined,
    SaveViewDialog(h, {
      key: "save-view",
      props: { view, suggested: options.title },
      onEmit: {
        Closed: () => Message.ClosedMenu(),
        Saved: ({ name }) => Message.SavedView({ name }),
      },
    })
  );
};

/** The Actions that open a dialog over the View. */
const DialogAction = Schema.Literals(["saveView", "wrapUp"]);

const isDialogAction = Schema.is(DialogAction);

/**
 * The dialog a dialog Action opens, or a notice saying why it doesn't:
 * the wrap-up works in Today only, and saving needs a View a Saved View can
 * narrow, with a Filter or a search to keep.
 */
const dialogStep = (
  action: typeof DialogAction.Type,
  route: IssuesRoute,
  query: string
): { readonly menu: typeof Menu.Type } | { readonly notice: string | null } => {
  if (action === "wrapUp") {
    return route._tag === "Today" ? { menu: "wrapUp" } : { notice: null };
  }

  if (viewToSave(route, query) === null) {
    return {
      notice: "Only My Issues, Unassigned and a Source’s View can be saved.",
    };
  }

  return hasFilters(filtersOf(route, query))
    ? { menu: "saveView" }
    : { notice: "Filter or search the View first, then save it." };
};

/** Today's "Wrap up" button, beside the date: `⇧W`. */
const wrapUpButton = (h: Html.H<typeof IssuesViewMessage.Type>, mod: ModKey) =>
  h.button
    .class("button button-quiet")
    .attr("type", "button")
    .on("click", Message.Requested({ action: "wrapUp" }))
    .children("Wrap up", Keycaps(h, shortcuts.wrapUp.keys, mod));

/** The end-of-day review of today's planned Issues, while it is open. */
const wrapUpOverlay = (
  h: Html.H<typeof IssuesViewMessage.Type>,
  options: {
    readonly menu: typeof Menu.Type;
    readonly route: IssuesRoute;
    readonly issues: readonly Issue[];
    readonly today: PlanDate;
  }
) => {
  if (options.menu !== "wrapUp" || options.route._tag !== "Today") {
    return null;
  }

  const { issues, today } = options;

  return Backdrop(
    h,
    Message.ClosedMenu(),
    WrapUpDialog(h, {
      key: "wrap-up",
      props: { issues, today, tomorrow: addDays(today, 1) },
      onEmit: {
        Closed: () => Message.ClosedMenu(),
        Moved: ({ text }) => Message.WrappedUp({ text }),
      },
    })
  );
};

/** The Issues in today's Day Plan, which other Views mark. */
const plannedSet = (data: ViewData): ReadonlySet<IssueId> =>
  new Set(data.plan === null ? undefined : data.plan.issueIds);

/**
 * Beside the View's title: Today's date and progress, or how many open
 * Issues the View has and how many pass the filters.
 */
const headingFacts = <M>(
  h: Html.H<M>,
  options: {
    readonly route: IssuesRoute;
    readonly today: PlanDate;
    readonly loaded: boolean;
    readonly data: ViewData;
    readonly filtered: boolean;
    readonly openCount: number;
  }
) => {
  const { data } = options;

  // With Done or Canceled shown, "of" the open Issues would read wrong.
  let count = String(options.openCount);

  if (wantsClosed(data.filters)) {
    count = String(data.total);
  } else if (options.filtered) {
    count = `${data.total} of ${options.openCount}`;
  }

  if (options.route._tag !== "Today") {
    return [options.loaded ? h.span.class("view-count").children(count) : null];
  }

  const done = data.all.filter(
    (issue) => issue.status.category === "done"
  ).length;

  return [
    h.span.class("view-date").children(planDateLabel(options.today)),
    options.loaded && data.all.length > 0
      ? h.span
          .class("view-count")
          .children(`${done} of ${data.all.length} done`)
      : null,
  ];
};

/** What an Issues View says when it has no Issues and no filters. */
const emptyView = <M>(
  h: Html.H<M>,
  options: {
    readonly route: IssuesRoute;
    readonly source: Source | undefined;
    readonly connections: number;
    readonly followed: number;
  }
) => {
  const empty = (
    title: string,
    text: string,
    link?: { readonly href: string; readonly label: string }
  ) =>
    h.div
      .class("empty")
      .children(
        h.h2.class("empty-title").children(title),
        h.p.class("muted").children(text),
        link === undefined
          ? null
          : h.a
              .class("button button-primary")
              .attr("href", link.href)
              .children(link.label)
      );

  if (options.connections === 0) {
    return empty(
      "Add a Connection",
      "Padukan lists Issues from every Connection. Add a Connection to Linear or GitHub to start.",
      {
        href: AppRoute.Connections.href({}),
        label: "Add a Connection",
      }
    );
  }

  switch (options.route._tag) {
    case "MyIssues": {
      return empty(
        "Nothing open is assigned to you",
        "New Issues show up here within a minute of being assigned to you."
      );
    }

    case "Unassigned": {
      return options.followed === 0
        ? empty(
            "Follow a Source to see its unassigned Issues",
            "Unassigned lists open Issues that nobody owns yet, in the Sources you follow.",
            { href: AppRoute.Sources.href({}), label: "Choose Sources" }
          )
        : empty(
            "Nothing is waiting for an owner",
            "Open Issues that nobody owns in your Followed Sources show up here."
          );
    }

    case "Today": {
      return empty(
        "Plan your day",
        "Press t on any Issue, or right-click it, to add it to today’s Day Plan. Its Status stays live here, so finishing it in its Provider shows it as done.",
        { href: AppRoute.MyIssues.href({}), label: "Go to My Issues" }
      );
    }

    case "NeedsReply": {
      return empty(
        "Nobody is waiting on you",
        "Issues assigned to you where someone else wrote the latest Comment, and Issues that mention you, show here until you reply. Snooze one with b to set it aside without replying.",
        { href: AppRoute.MyIssues.href({}), label: "Go to My Issues" }
      );
    }

    case "Snoozed": {
      return empty(
        "Nothing is snoozed",
        "Press b on an Issue to hide it until a date, or until it changes. It shows here until then, with when it comes back.",
        { href: AppRoute.MyIssues.href({}), label: "Go to My Issues" }
      );
    }

    case "Source": {
      return options.source === undefined
        ? empty(
            "This Source isn’t here",
            "Its Connection may have been disconnected.",
            { href: AppRoute.Sources.href({}), label: "See your Sources" }
          )
        : empty(
            "Nothing open in this Source",
            options.source.followed
              ? "A Source you just followed fills in over the next minute."
              : "None of its open Issues are assigned to you."
          );
    }

    default: {
      return options.route satisfies never;
    }
  }
};

/**
 * An Issues View: My Issues (open Issues assigned to the User in every
 * Connection), Unassigned (open Issues nobody owns in the Followed Sources)
 * or one Source (its open Issues, whoever owns them). Each shows as a List
 * or a Board, grouped, ordered and filtered. There is always exactly one
 * focused Issue. `j`/`k` move it (and `h`/`l` across a Board's
 * columns), `Enter` opens the detail panel, `s` changes Status, `m` writes
 * a Comment, `o` opens the Issue in its Provider, `⌘C` copies its link,
 * `r` refreshes it from its Provider, `f` filters, `/`
 * searches and `v` switches between List and Board. `x` selects Issues
 * (`⇧J`/`⇧K` while moving), and then `s` and `t` act on all of them.
 */
export const IssuesViewNoDeps = Html.component({
  name: "IssuesView",
  props: Schema.Struct({
    active: Schema.Boolean,
    mod: ModKey,
    request: Schema.NullOr(IssueRequest),
    /** An Issue picked in the palette's search, to open. */
    reveal: Schema.NullOr(IssueReveal),
    route: IssuesRoute,
    display: Display,
    /** Today's date where the User is, which names today's Day Plan. */
    today: PlanDate,
  }),
  model: Schema.Struct({
    focused: Schema.NullOr(IssueId),
    panel: Schema.Boolean,
    /** Bumped by `m`, so the panel focuses its Comment box again. */
    compose: Schema.Int,
    menu: Menu,
    select: OpenSelect,
    toast: Schema.NullOr(Toast),
    /** What keeps a "Moved …" toast from leaving on its own for now. */
    toastHold: ToastHold,
    /** The page is hidden, which holds a "Moved …" toast too. */
    pageHidden: Schema.Boolean,
    /** The Status changes on their way, which become the toast. */
    batch: Schema.NullOr(ChangeBatch),
    /** Bumped per batch, so a late answer to an old one is ignored. */
    batchSeq: Schema.Int,
    flash: Schema.NullOr(Flash),
    /** Bumped per confirmation, so each one leaves on its own clock. */
    flashSeq: Schema.Int,
    /** The Issues the open Status menu acts on. */
    statusTargets: Schema.Array(IssueId),
    /** The Issues the open assignee menu acts on. */
    assigneeTargets: Schema.Array(IssueId),
    /** The Issues the open Snooze or Remind me menu acts on. */
    snoozeTargets: Schema.Array(IssueId),
    /** What is typed in the Snooze or Remind me menu: maybe a date. */
    snoozeText: Schema.String,
    /** The selected Issues, in the order they were picked. */
    selected: Schema.Array(IssueId),
    /** Where `⇧J`/`⇧K` and ⇧-click select from: the Issue picked last. */
    anchor: Schema.NullOr(IssueId),
    /** Search text. Kept here, not in the URL, so typing never lags. */
    query: Schema.String,
    /** Pages shown per group, past the first. */
    pages: Schema.Record(Schema.String, Schema.Int),
    /** A follow or unfollow is on its way. */
    following: Schema.Boolean,
    notice: Schema.NullOr(Schema.String),
    /** The focused Issue's right-click menu is open. */
    issueMenu: Schema.Boolean,
    /** The tooltip the pointer rests on. */
    hint: Hover(Hint),
    /** The Issue the pointer rests on, for its preview card. */
    preview: Hover(IssueHover),
    /** An Issue to open once the View's Issues load. */
    reveal: Schema.NullOr(IssueToOpen),
  }),
  message: IssuesViewMessage,
  events: IssuesViewEvents,
  queries: {
    issues: {
      query: ListIssues,
      args: ($) => {
        const route = filteredRoute($.props.route);

        return route === null ? undefined : listArgs(route);
      },
      onChange: (result) =>
        AsyncResult.isSuccess(result) ? Message.LoadedIssues() : undefined,
    },
    connections: { query: ListConnections, args: () => ({}) },
    sources: { query: ListSources, args: () => ({}) },
    plan: {
      query: GetDayPlan,
      args: ($) => ({ params: { date: $.props.today } }),
      onChange: (result) =>
        AsyncResult.isSuccess(result) ? Message.LoadedIssues() : undefined,
    },
  },
}).make({
  // A Source View opened with `?issue=` opens that Issue once it loads.
  init: ($) => {
    const target = issueParam($.props.route);

    return $.set({
      focused: target?.issueId ?? null,
      panel: target !== null,
      compose: 0,
      menu: "none" as const,
      select: "none" as const,
      toast: null,
      toastHold: noToastHold,
      pageHidden: false,
      batch: null,
      batchSeq: 0,
      flash: null,
      flashSeq: 0,
      statusTargets: [],
      assigneeTargets: [],
      snoozeTargets: [],
      snoozeText: "",
      selected: [],
      anchor: null,
      query: searchParam($.props.route) ?? "",
      pages: {},
      following: false,
      notice: null,
      issueMenu: false,
      hint: noHover,
      preview: noHover,
      reveal: target,
    }).run(...dropIssueParam($.props.route));
  },
  onPropsChange: (props, previous) => {
    if (props.request !== null && props.request.seq !== previous.request?.seq) {
      return requestMessage(props.request.action);
    }

    if (props.reveal !== null && props.reveal.seq !== previous.reveal?.seq) {
      return Message.Revealed({
        issueId: props.reveal.issueId,
        sourceId: props.reveal.sourceId,
      });
    }

    // A link with `?q=`, such as a Saved View's, sets the search.
    if (searchParam(props.route) !== searchParam(previous.route)) {
      return Message.TypedSearch({ text: searchParam(props.route) ?? "" });
    }

    const target = issueParam(props.route);

    return target !== null &&
      target.issueId !== issueParam(previous.route)?.issueId
      ? Message.Revealed(target)
      : undefined;
  },
  update: {
    PressedNext: ($) => {
      const data = viewData(
        $.queries,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const next = moveVertically(
        data.groups,
        $.model.focused,
        displayOf($.props.route, $.props.display).layout,
        1
      );

      return next === null
        ? $.model
        : $.evolve({ focused: next.id, compose: 0 }).run(...focusRow);
    },
    PressedPrevious: ($) => {
      const data = viewData(
        $.queries,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const previous = moveVertically(
        data.groups,
        $.model.focused,
        displayOf($.props.route, $.props.display).layout,
        -1
      );

      return previous === null
        ? $.model
        : $.evolve({ focused: previous.id, compose: 0 }).run(...focusRow);
    },
    PressedLeft: ($) => {
      const data = viewData(
        $.queries,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const left = moveHorizontally(data.groups, $.model.focused, -1);

      return left === null
        ? $.model
        : $.evolve({ focused: left.id, compose: 0 }).run(...focusRow);
    },
    PressedRight: ($) => {
      const data = viewData(
        $.queries,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const right = moveHorizontally(data.groups, $.model.focused, 1);

      return right === null
        ? $.model
        : $.evolve({ focused: right.id, compose: 0 }).run(...focusRow);
    },
    PressedExtendNext: ($) => {
      const data = viewData(
        $.queries,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const from = focusedIssue(data, $.model.focused);

      if (from === undefined) {
        return $.model;
      }

      const to =
        moveVertically(
          data.groups,
          from.id,
          displayOf($.props.route, $.props.display).layout,
          1
        ) ?? from;

      return $.evolve({
        focused: to.id,
        compose: 0,
        selected: extendSelection(data.rows, $.model, from.id, to.id),
        anchor: $.model.anchor ?? from.id,
      }).run(...focusRow);
    },
    PressedExtendPrevious: ($) => {
      const data = viewData(
        $.queries,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const from = focusedIssue(data, $.model.focused);

      if (from === undefined) {
        return $.model;
      }

      const to =
        moveVertically(
          data.groups,
          from.id,
          displayOf($.props.route, $.props.display).layout,
          -1
        ) ?? from;

      return $.evolve({
        focused: to.id,
        compose: 0,
        selected: extendSelection(data.rows, $.model, from.id, to.id),
        anchor: $.model.anchor ?? from.id,
      }).run(...focusRow);
    },
    // Esc closes the panel first, then clears the selection.
    PressedEscape: ($) =>
      $.model.panel
        ? $.evolve({ panel: false, compose: 0 }).run(...focusRow)
        : $.evolve({ selected: [], anchor: null }),
    PressedToggleLayout: ($) =>
      $.props.route._tag === "Today"
        ? $.model
        : $.emit(
            IssuesViewEvents.ChangedDisplay({
              display: {
                ...$.props.display,
                layout: $.props.display.layout === "list" ? "board" : "list",
              },
            })
          ),
    Requested: ($, { action, only }) => {
      if (isIssueStepAction(action)) {
        const data = viewData(
          $.queries,
          $.props.route,
          $.model.query,
          $.props.display
        );

        const issue = focusedIssue(data, $.model.focused);

        if (issue === undefined) {
          return $.model;
        }

        const step = issueStep(action, {
          issue,
          targets: targetsOf(data, $.model, only),
          compose: $.model.compose,
        });

        return $.evolve(step.model)
          .emit(
            ...menuChange(
              $.model.menu,
              "menu" in step.model ? step.model.menu : $.model.menu
            )
          )
          .run(...step.commands);
      }

      if (isSelectionAction(action)) {
        return $.evolve(
          selectionStep(
            viewData($.queries, $.props.route, $.model.query, $.props.display),
            $.model,
            action
          )
        );
      }

      if (isDialogAction(action)) {
        const step = dialogStep(action, $.props.route, $.model.query);

        return "notice" in step
          ? $.evolve(step)
          : $.evolve({ menu: step.menu, select: "none" }).emit(
              ...menuChange($.model.menu, step.menu)
            );
      }

      if (isPlanAction(action)) {
        const data = viewData(
          $.queries,
          $.props.route,
          $.model.query,
          $.props.display
        );

        const step = planStep(
          $.props.route,
          data,
          $.model.focused,
          targetsOf(data, $.model, only),
          action
        );

        if (step === null) {
          return $.model;
        }

        const save = planSave(step.plan, step.change);

        // A key moves focus with the Issue; a button in the panel keeps it.
        return $.evolve({ focused: step.focused, notice: save.notice }).run(
          ...save.commands,
          ...(only === undefined ? focusRow : [scroll])
        );
      }

      switch (action) {
        // Today keeps the plan's own order, with no filters or search.
        case "filter": {
          return $.props.route._tag === "Today"
            ? $.model
            : $.evolve({ menu: "filter", select: "none" }).emit(
                ...menuChange($.model.menu, "filter")
              );
        }

        case "search": {
          return $.props.route._tag === "Today"
            ? $.model
            : $.run(HtmlCommand.focus(SearchInput, () => Message.MovedFocus()));
        }

        case "clearFilters": {
          const filtered = filteredRoute($.props.route);

          return filtered === null
            ? $.model
            : $.evolve({ query: "" }).run(writeFilters(filtered, noFilters));
        }

        case "read": {
          const targets = targetsOf(
            viewData($.queries, $.props.route, $.model.query, $.props.display),
            $.model,
            only
          );

          return $.run(...markReadCommands(targets));
        }

        case "snooze":
        case "remind": {
          const data = viewData(
            $.queries,
            $.props.route,
            $.model.query,
            $.props.display
          );

          const step = snoozeStep(
            action,
            $.props.route,
            data,
            $.model,
            targetsOf(data, $.model, only)
          );

          return $.evolve(step.model)
            .emit(...step.events)
            .run(...step.commands);
        }

        default: {
          return action satisfies never;
        }
      }
    },
    RequestedGroups: ($, { action }) => {
      const data = viewData(
        $.queries,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const collapsed = requestedCollapse(
        action,
        data,
        $.model.focused,
        displayOf($.props.route, $.props.display)
      );

      if (collapsed === null) {
        return $.model;
      }

      const step = collapseStep(data, $.model, $.props.display, collapsed);

      return $.evolve(step.model)
        .emit(IssuesViewEvents.ChangedDisplay({ display: step.display }))
        .run(...focusRow);
    },
    Revealed: ($, target) => {
      const step = revealStep(
        $.queries,
        $.props.route,
        { query: $.model.query, display: $.props.display },
        target
      );

      const next = $.evolve(step.model)
        .emit(
          ...menuChange(
            $.model.menu,
            "menu" in step.model ? step.model.menu : $.model.menu
          )
        )
        .run(...dropIssueParam($.props.route), ...step.commands);

      return step.display === null
        ? next
        : next.emit(IssuesViewEvents.ChangedDisplay({ display: step.display }));
    },
    LoadedIssues: ($) => {
      if ($.model.reveal === null) {
        return $.model;
      }

      const step = revealStep(
        $.queries,
        $.props.route,
        { query: $.model.query, display: $.props.display },
        $.model.reveal
      );

      const next = $.evolve(step.model)
        .emit(
          ...menuChange(
            $.model.menu,
            "menu" in step.model ? step.model.menu : $.model.menu
          )
        )
        .run(...step.commands);

      return step.display === null
        ? next
        : next.emit(IssuesViewEvents.ChangedDisplay({ display: step.display }));
    },
    // A click or tap opens the panel, so touch reaches it without Enter.
    // With ⇧ it selects a range, and with ⌘ or Ctrl it selects one Issue.
    ClickedRow: ($, { id, range, toggle }) => {
      if (toggle) {
        return $.evolve({
          focused: id,
          selected: toggleSelected($.model.selected, id),
          anchor: id,
        });
      }

      if (!range) {
        return $.evolve({ focused: id, panel: true });
      }

      const data = viewData(
        $.queries,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const from = focusedIssue(data, $.model.focused)?.id ?? id;

      return $.evolve({
        focused: id,
        selected: extendSelection(data.rows, $.model, from, id),
        anchor: $.model.anchor ?? from,
      });
    },
    ScrolledToFocus: ($) => $.model,
    MovedFocus: ($) => $.model,
    // Each Issue moves to its own Provider's Status; one already there
    // stays out of the batch.
    PickedStatus: ($, { moves }) => {
      const data = viewData(
        $.queries,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const closed = $.evolve({ menu: "none", statusTargets: [] }).emit(
        ...menuChange($.model.menu, "none")
      );

      const changes = moves.flatMap(({ issueId, status }) => {
        const issue = data.rows.find((row) => row.id === issueId);

        return issue === undefined ||
          issue.status.externalId === status.externalId
          ? []
          : [
              {
                _tag: "Status" as const,
                issueId,
                key: issue.key,
                from: issue.status,
                to: status,
              },
            ];
      });

      if (changes.length === 0) {
        return closed.run(...afterMenu);
      }

      const batch = startBatch({
        route: $.props.route,
        data,
        focused: focusedIssue(data, $.model.focused)?.id ?? null,
        seq: $.model.batchSeq + 1,
        changes,
      });

      return closed.evolve(batch.model).run(...batch.commands, ...afterMenu);
    },
    // Each target goes to the picked assignee; one already there stays out
    // of the batch.
    PickedAssignee: ($, { value }) => {
      const data = viewData(
        $.queries,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const targets = $.model.assigneeTargets;

      const closed = $.evolve({ menu: "none", assigneeTargets: [] }).emit(
        ...menuChange($.model.menu, "none")
      );

      if (!isAssignTo(value)) {
        return closed.run(...afterMenu);
      }

      const changes = data.rows.flatMap((issue) =>
        targets.includes(issue.id) && issue.assignee !== value
          ? [
              {
                _tag: "Assignee" as const,
                issueId: issue.id,
                key: issue.key,
                from: issue.assignee,
                to: value,
              },
            ]
          : []
      );

      if (changes.length === 0) {
        return closed.run(...afterMenu);
      }

      const batch = startBatch({
        route: $.props.route,
        data,
        focused: focusedIssue(data, $.model.focused)?.id ?? null,
        seq: $.model.batchSeq + 1,
        changes,
      });

      return closed.evolve(batch.model).run(...batch.commands, ...afterMenu);
    },
    ClosedMenu: ($) =>
      $.evolve({
        menu: "none",
        statusTargets: [],
        assigneeTargets: [],
        snoozeTargets: [],
        snoozeText: "",
      })
        .emit(...menuChange($.model.menu, "none"))
        .run(...afterMenu),
    ClosedPanel: ($) => $.evolve({ panel: false, compose: 0 }).run(...focusRow),
    Changed: ($, { seq, change }) => {
      const next = settle($.model.batch, seq, change, true);

      return next === null ? $.model : $.evolve(next);
    },
    // The patch has dropped, so the row is back. Once the batch is in,
    // focus goes to the first Issue that failed.
    Failed: ($, { seq, change }) => {
      const next = settle($.model.batch, seq, change, false);
      const firstFailed = next?.toast?.failed[0];

      if (next === null) {
        return $.model;
      }

      return firstFailed === undefined
        ? $.evolve(next)
        : $.evolve({ ...next, focused: firstFailed.issueId }).run(scroll);
    },
    PressedUndo: ($) => {
      const { toast } = $.model;
      const [first] = toast?.moved ?? [];
      const changes = reverseAll(toast?.moved ?? []);

      if (toast === null || first === undefined || changes === null) {
        return $.model;
      }

      const batch = startBatch({
        route: $.props.route,
        data: viewData(
          $.queries,
          $.props.route,
          $.model.query,
          $.props.display
        ),
        focused: first.issueId,
        seq: $.model.batchSeq + 1,
        changes,
      });

      return $.evolve(batch.model).run(...batch.commands, ...focusRow);
    },
    PressedRetry: ($) => {
      const { toast } = $.model;

      if (toast === null || toast.failed.length === 0) {
        return $.model;
      }

      const data = viewData(
        $.queries,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const batch = startBatch({
        route: $.props.route,
        data,
        focused: focusedIssue(data, $.model.focused)?.id ?? null,
        seq: $.model.batchSeq + 1,
        changes: toast.failed,
      });

      return $.evolve(batch.model).run(...batch.commands);
    },
    DismissedToast: ($) => $.evolve({ toast: null, toastHold: noToastHold }),
    PressedCopy: ($) => {
      const issue = focusedIssue(
        viewData($.queries, $.props.route, $.model.query, $.props.display),
        $.model.focused
      );

      const key = issue?.key ?? "";

      return $.run(
        CopyOnKey.make({
          text: issue === undefined ? null : Option.getOrNull(issue.url),
        }).pipe(Command.map((outcome) => Message.Copied({ key, outcome })))
      );
    },
    Copied: ($, { key, outcome }) => {
      switch (outcome) {
        case "selection": {
          return $.model;
        }

        case "text": {
          return $.evolve({
            flash: {
              seq: $.model.flashSeq + 1,
              text: `Copied the link to ${key}.`,
            },
            flashSeq: $.model.flashSeq + 1,
          });
        }

        case "nothing": {
          return key === ""
            ? $.model
            : $.evolve({ notice: noPageNotice(key, "link to copy") });
        }

        case "failed": {
          return $.evolve({
            notice: "The browser didn’t let Padukan copy. Try again.",
          });
        }

        default: {
          return outcome satisfies never;
        }
      }
    },
    Refreshed: ($, { key }) =>
      $.evolve({
        flash: { seq: $.model.flashSeq + 1, text: `Refreshed ${key}.` },
        flashSeq: $.model.flashSeq + 1,
      }),
    FailedRefresh: ($, { key, gone }) =>
      $.evolve({
        notice: gone
          ? `${key} is gone from its Provider, or you can no longer see it.`
          : `Couldn’t refresh ${key}. Try again in a moment.`,
      }),
    DismissedFlash: ($) => $.evolve({ flash: null }),
    TypedSearch: ($, { text }) => $.evolve({ query: text }),
    PressedLeaveSearch: ($) =>
      $.run(HtmlCommand.blur(SearchInput, () => Message.MovedFocus())),
    ClickedClearSearch: ($) =>
      $.evolve({ query: "" }).run(
        HtmlCommand.focus(SearchInput, () => Message.MovedFocus())
      ),
    PickedFilter: ($, { value }) => {
      const picked = splitFilterValue(value);
      const route = filteredRoute($.props.route);

      if (picked === null || route === null) {
        return $.model;
      }

      return $.run(
        writeFilters(
          route,
          toggleFilter(
            filtersOf(route, $.model.query),
            picked.field,
            picked.value
          )
        )
      );
    },
    RemovedFilter: ($, { field }) => {
      const route = filteredRoute($.props.route);

      if (route === null) {
        return $.model;
      }

      const filters = filtersOf(route, $.model.query);

      return $.run(
        writeFilters(route, {
          ...filters,
          values: { ...filters.values, [field]: [] },
        })
      );
    },
    ClickedClearFilters: ($) => {
      const route = filteredRoute($.props.route);

      return route === null
        ? $.model
        : $.evolve({ query: "" }).run(writeFilters(route, noFilters));
    },
    PatchedSearch: ($) => $.model,
    PickedLayout: ($, { layout }) =>
      $.emit(
        IssuesViewEvents.ChangedDisplay({
          display: { ...$.props.display, layout },
        })
      ),
    ToggledSelect: ($, { select }) => $.evolve({ select }),
    PickedGrouping: ($, { grouping }) =>
      $.evolve({ select: "none" }).emit(
        IssuesViewEvents.ChangedDisplay({
          display: { ...$.props.display, grouping },
        })
      ),
    PickedOrdering: ($, { ordering }) =>
      $.evolve({ select: "none" }).emit(
        IssuesViewEvents.ChangedDisplay({
          display: { ...$.props.display, ordering },
        })
      ),
    PressedShowMore: ($, { group }) =>
      $.evolve({
        pages: (pages) => ({ ...pages, [group]: (pages[group] ?? 1) + 1 }),
      }),
    ClickedGroup: ($, { group }) => {
      const step = collapseStep(
        viewData($.queries, $.props.route, $.model.query, $.props.display),
        $.model,
        $.props.display,
        toggleCollapsed($.props.display.collapsed, group)
      );

      return $.evolve(step.model).emit(
        IssuesViewEvents.ChangedDisplay({ display: step.display })
      );
    },
    CheckedGroup: ($, { group }) => {
      const data = viewData(
        $.queries,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const issues = data.groups.find(({ key }) => key === group)?.issues ?? [];

      return $.evolve({
        selected: toggleGroup(
          $.model.selected,
          issues.map((issue) => issue.id)
        ),
      });
    },
    SavedPlan: ($) => $.model,
    // The patch has dropped, so the plan is back as it was.
    FailedPlan: ($) =>
      $.evolve({
        notice:
          "Couldn’t save today’s Day Plan. Check your internet connection and try again.",
      }),
    MarkedRead: ($) => $.model,
    TypedSnooze: ($, { text }) => $.evolve({ snoozeText: text }),
    PickedSnooze: ($, { value }) => {
      const data = viewData(
        $.queries,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const remind = $.model.menu === "remind";

      const targets = data.rows.filter((issue) =>
        $.model.snoozeTargets.includes(issue.id)
      );

      const closed = $.evolve({
        menu: "none",
        snoozeTargets: [],
        snoozeText: "",
      }).emit(...menuChange($.model.menu, "none"));

      const date = isPlanDate(value) ? value : null;

      if (targets.length === 0 || (date === null && value !== UNTIL_CHANGE)) {
        return closed.run(...afterMenu);
      }

      return closed
        .evolve(leavingStep($.props.route, data, $.model, targets))
        .run(
          snoozeCommand({ targets, date, remind, today: $.props.today }),
          ...afterMenu
        );
    },
    Snoozed: ($, { text }) =>
      $.evolve({
        flash: { seq: $.model.flashSeq + 1, text },
        flashSeq: $.model.flashSeq + 1,
      }),
    SavedView: ($, { name }) =>
      $.evolve({
        menu: "none",
        flash: {
          seq: $.model.flashSeq + 1,
          text: `Saved the View ${name}. It’s in the sidebar.`,
        },
        flashSeq: $.model.flashSeq + 1,
      })
        .emit(...menuChange($.model.menu, "none"))
        .run(...afterMenu),
    WrappedUp: ($, { text }) =>
      $.evolve({
        menu: "none",
        flash: { seq: $.model.flashSeq + 1, text },
        flashSeq: $.model.flashSeq + 1,
      })
        .emit(...menuChange($.model.menu, "none"))
        .run(...afterMenu),
    // The patch has dropped, so the Issues are back where they were.
    FailedSnooze: ($, { full }) =>
      $.evolve({
        notice: full
          ? fullPlanNotice
          : "Couldn't snooze or bring back the Issues. Check your connection and try again.",
      }),
    // The patch has dropped, so the rows are back as they were.
    FailedRead: ($) =>
      $.evolve({
        notice:
          "Couldn't mark the Issues read or unread. Check your connection and try again.",
      }),
    // A right click focuses the Issue, so the menu's Actions act on it as
    // their keys do.
    OpenedIssueMenu: ($, { rowId }) => {
      const data = viewData(
        $.queries,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const issue = issueOfRowId(data.rows, rowId);

      return issue === undefined
        ? $.model
        : $.evolve({
            focused: issue.id,
            issueMenu: true,
            select: "none",
            preview: noHover,
          });
    },
    ClosedIssueMenu: ($) => $.evolve({ issueMenu: false }),
    EnteredHint: ($, { hint: item }) =>
      $.evolve({
        hint: (hover) => hoverEntered(hover, item, { instantWhenWarm: true }),
      }),
    LeftHint: ($, { anchor }) =>
      $.evolve({ hint: (hover) => hoverLeft(hover, anchor) }),
    ElapsedHint: ($) => $.evolve({ hint: hoverElapsed }),
    CooledHint: ($) => $.evolve({ hint: hoverCooled }),
    // Each Issue waits out the delay, so a preview never chases the
    // pointer down the list.
    EnteredIssue: ($, { target }) =>
      $.evolve({
        preview: (hover) =>
          hoverEntered(hover, target, { instantWhenWarm: false }),
      }),
    LeftIssue: ($, { anchor }) =>
      $.evolve({ preview: (hover) => hoverLeft(hover, anchor) }),
    ElapsedPreview: ($) => $.evolve({ preview: hoverElapsed }),
    CooledPreview: ($) => $.evolve({ preview: hoverCooled }),
    PlacedHover: ($) => $.model,
    // Following clears the Connection's sync cursor, so a sync right away
    // starts filling in the Source's Issues.
    ClickedFollow: ($, { followed }) => {
      const source = viewedSource($.props.route, $.queries.sources);

      if (source === undefined || $.model.following) {
        return $.model;
      }

      return $.evolve({ following: true, notice: null }).run(
        FollowSource.make({
          params: { id: source.id },
          payload: { followed },
        }).pipe(
          Command.match({
            onSuccess: () => Message.Followed({ followed }),
            onFailure: () => Message.FailedFollow(),
          })
        )
      );
    },
    Followed: ($, { followed }) => {
      const source = viewedSource($.props.route, $.queries.sources);
      const done = $.evolve({ following: false });

      return followed && source !== undefined
        ? done.run(
            SyncConnection.make({
              params: { id: source.connectionId },
            }).pipe(
              Command.match({
                onSuccess: () => Message.MovedFocus(),
                onFailure: () => Message.MovedFocus(),
              })
            )
          )
        : done;
    },
    FailedFollow: ($) =>
      $.evolve({
        following: false,
        notice: "Changing whether you follow this Source failed. Try again.",
      }),
    HeldToast: ($, { by, held }) =>
      $.evolve({ toastHold: (hold) => ({ ...hold, [by]: held }) }),
    ChangedVisibility: ($, { visible }) => $.evolve({ pageHidden: !visible }),
  },
  subscriptions: ({ props, model }) => [
    ...hoverSubscriptions("hint", model.hint, {
      delay: HINT_DELAY,
      onElapsed: Message.ElapsedHint(),
      onCooled: Message.CooledHint(),
    }),
    ...hoverSubscriptions("preview", model.preview, {
      delay: PREVIEW_DELAY,
      onElapsed: Message.ElapsedPreview(),
      onCooled: Message.CooledPreview(),
    }),
    ...(model.flash === null
      ? []
      : [
          Subscription.make(
            `flash-${model.flash.seq}`,
            Stream.tick(FLASH_FOR).pipe(
              Stream.drop(1),
              Stream.take(1),
              Stream.map(() => Message.DismissedFlash())
            )
          ),
        ]),
    // A confirmation leaves on its own; a failure stays until handled.
    // The pointer on it, focus in it or a hidden page pause the clock, and
    // it starts over once they let go.
    ...(model.toast !== null && toastKind(model.toast) === "moved"
      ? [
          HtmlSubscription.onVisibility((visible) =>
            Message.ChangedVisibility({ visible })
          ),
          ...(model.toastHold.pointer ||
          model.toastHold.focus ||
          model.pageHidden
            ? []
            : [
                Subscription.make(
                  `toast-${model.toast.seq}`,
                  Stream.tick(TOAST_FOR).pipe(
                    Stream.drop(1),
                    Stream.take(1),
                    Stream.map(() => Message.DismissedToast())
                  )
                ),
              ]),
        ]
      : []),
    ...(props.active &&
    model.menu === "none" &&
    model.select === "none" &&
    !model.issueMenu
      ? [
          HtmlSubscription.keySequences([
            { key: "j", message: Message.PressedNext() },
            { key: "ArrowDown", shift: false, message: Message.PressedNext() },
            { key: "k", message: Message.PressedPrevious() },
            {
              key: "ArrowUp",
              shift: false,
              message: Message.PressedPrevious(),
            },
            { key: "J", shift: true, message: Message.PressedExtendNext() },
            {
              key: "ArrowDown",
              shift: true,
              message: Message.PressedExtendNext(),
            },
            { key: "K", shift: true, message: Message.PressedExtendPrevious() },
            {
              key: "ArrowUp",
              shift: true,
              message: Message.PressedExtendPrevious(),
            },
            { key: "x", message: Message.Requested({ action: "select" }) },
            {
              key: "X",
              shift: true,
              message: Message.Requested({ action: "selectGroup" }),
            },
            ...(displayOf(props.route, props.display).layout === "board"
              ? [
                  { key: "h", message: Message.PressedLeft() },
                  { key: "ArrowLeft", message: Message.PressedLeft() },
                  { key: "l", message: Message.PressedRight() },
                  { key: "ArrowRight", message: Message.PressedRight() },
                ]
              : []),
            { key: "o", message: Message.Requested({ action: "open" }) },
            { key: "c", mod: true, message: Message.PressedCopy() },
            { key: "r", message: Message.Requested({ action: "refresh" }) },
            { key: "Enter", message: Message.Requested({ action: "detail" }) },
            { key: "s", message: Message.Requested({ action: "status" }) },
            { key: "a", message: Message.Requested({ action: "assign" }) },
            { key: "m", message: Message.Requested({ action: "comment" }) },
            { key: "t", message: Message.Requested({ action: "plan" }) },
            { key: "u", message: Message.Requested({ action: "read" }) },
            { key: "b", message: Message.Requested({ action: "snooze" }) },
            {
              key: "B",
              shift: true,
              message: Message.Requested({ action: "remind" }),
            },
            ...(props.route._tag === "Today"
              ? [
                  {
                    key: "ArrowUp",
                    alt: true,
                    message: Message.Requested({ action: "moveUp" }),
                  },
                  {
                    key: "ArrowDown",
                    alt: true,
                    message: Message.Requested({ action: "moveDown" }),
                  },
                  {
                    key: "T",
                    shift: true,
                    message: Message.Requested({ action: "carryOver" }),
                  },
                  {
                    key: "D",
                    shift: true,
                    message: Message.Requested({ action: "planDue" }),
                  },
                  {
                    key: "W",
                    shift: true,
                    message: Message.Requested({ action: "wrapUp" }),
                  },
                ]
              : [
                  {
                    key: "f",
                    message: Message.Requested({ action: "filter" }),
                  },
                  {
                    key: "/",
                    message: Message.Requested({ action: "search" }),
                  },
                  { key: "v", message: Message.PressedToggleLayout() },
                  {
                    key: "-",
                    message: Message.RequestedGroups({
                      action: "collapseGroup",
                    }),
                  },
                ]),
            ...(model.panel || model.selected.length > 0
              ? [{ key: "Escape", message: Message.PressedEscape() }]
              : []),
            ...[toastAction(model.toast)].flatMap((action) =>
              action === null ? [] : [{ key: "z", message: action.message }]
            ),
          ]),
        ]
      : []),
  ],
  // The tab says what the View's header says.
  head: ($) => [
    Head.title(
      viewTitle($.props.route, viewedSource($.props.route, $.queries.sources))
    ),
  ],
  view: (h, model) => {
    const { route, display: savedDisplay } = h.props;
    const display = displayOf(route, savedDisplay);

    const data = viewData(h.queries, route, model.query, savedDisplay);

    const labels = new Map(
      data.connections.map((c) => [c.id, connectionLabel(c)])
    );

    const labelOf = (issue: Issue) => labels.get(issue.connectionId) ?? "";

    const focused = focusedIssue(data, model.focused);
    const filtered = hasFilters(data.filters);
    const source = viewedSource(route, h.queries.sources);

    const followedCount = followedIn(h.queries.sources);

    const openCount = data.all.filter((issue) =>
      isOpenCategory(issue.status.category)
    ).length;

    const isToday = route._tag === "Today";

    /** What the body waits on: the Day Plan in Today, the list elsewhere. */
    const loaded: AsyncResult.AsyncResult<unknown, unknown> = isToday
      ? h.queries.plan
      : h.queries.issues;

    const plannedIds = plannedSet(data);
    const selected = selectedIssues(data, model.selected);
    const selectedIds = new Set(selected.map((issue) => issue.id));
    const targets = targetsOf(data, model);

    const header = h.header.class("view-header").children(
      h.div.class("view-heading").children(
        h.h1
          .class("view-title")
          .attr("id", "view-title")
          .children(viewTitle(route, source)),
        ...headingFacts(h, {
          route,
          today: h.props.today,
          loaded: AsyncResult.isSuccess(loaded),
          data,
          filtered,
          openCount,
        }),
        followButton(
          h,
          source,
          model.following,
          (followed) => Message.ClickedFollow({ followed }),
          hintEvents
        )
      ),
      isToday
        ? wrapUpButton(h, h.props.mod)
        : h.div
            .class("display-controls")
            .attr("role", "group")
            .attr("aria-label", "Display")
            .children(
              h.div
                .class("segmented")
                .attr("role", "group")
                .attr("aria-label", "Layout")
                .children(
                  Layout.literals.map((layout) =>
                    withHint(
                      h.button
                        .key(layout)
                        .class("segmented-button")
                        .attrs({
                          type: "button",
                          "aria-pressed": `${display.layout === layout}`,
                        }),
                      hint(
                        `hint-layout-${layout}`,
                        `Show as ${layoutLabels[layout]}`,
                        shortcuts.toggleLayout.keys
                      ),
                      hintEvents
                    )
                      .on("click", Message.PickedLayout({ layout }))
                      .children(
                        h.span
                          .class(`layout-icon layout-icon-${layout}`)
                          .attr("aria-hidden", "true"),
                        // Hidden on a phone, where the icon stands for it.
                        h.span
                          .class("segmented-label")
                          .children(layoutLabels[layout])
                      )
                  )
                ),
              SelectField(h, {
                key: "grouping",
                label: "Group",
                inline: true,
                open: model.select === "grouping",
                value: display.grouping,
                options: groupingOptions,
                onOpenChange: (open) =>
                  Message.ToggledSelect({ select: open ? "grouping" : "none" }),
                onPick: (value) =>
                  isGrouping(value)
                    ? Message.PickedGrouping({ grouping: value })
                    : Message.ToggledSelect({ select: "none" }),
              }),
              SelectField(h, {
                key: "ordering",
                label: "Order",
                inline: true,
                open: model.select === "ordering",
                value: display.ordering,
                options: orderingOptions,
                onOpenChange: (open) =>
                  Message.ToggledSelect({ select: open ? "ordering" : "none" }),
                onPick: (value) =>
                  isOrdering(value)
                    ? Message.PickedOrdering({ ordering: value })
                    : Message.ToggledSelect({ select: "none" }),
              })
            )
    );

    const activeFields = filterFields.filter(
      (field) => data.filters.values[field].length > 0
    );

    const toolbar = h.div.class("view-toolbar").children(
      h.div.class("search").children(
        h.span.class("search-icon").attr("aria-hidden", "true"),
        h.input
          .ref(SearchInput)
          .class("search-input")
          .attrs({
            type: "search",
            placeholder: "Search by title or key",
            "aria-label": "Search Issues by title or key",
            autocomplete: "off",
            spellcheck: "false",
            enterkeyhint: "search",
          })
          .value(model.query)
          .on("input", ({ value }) => Message.TypedSearch({ text: value }))
          .on("keydown", searchKeys, { preventDefault: true }),
        model.query === ""
          ? h.kbd.class("search-kbd").children("/")
          : withHint(
              h.button
                .class("search-clear")
                .attrs({ type: "button", "aria-label": "Clear search" }),
              hint("hint-clear-search", "Clear search"),
              hintEvents
            ).on("click", Message.ClickedClearSearch())
      ),
      h.button
        .class("button button-quiet toolbar-button")
        .attrs({ type: "button", "aria-haspopup": "dialog" })
        .on("click", Message.Requested({ action: "filter" }))
        .children(
          h.span.class("filter-icon").attr("aria-hidden", "true"),
          "Filter",
          Keycaps(h, shortcuts.filter.keys, h.props.mod)
        ),
      activeFields.map((field) =>
        h.span
          .key(field)
          .class("filter-chip")
          .children(
            withHint(
              h.button.class("filter-chip-body").attrs({
                type: "button",
                "aria-label": `Change the ${filterFieldLabels[field]} filter`,
              }),
              hint(
                `hint-filter-${field}`,
                `Change the ${filterFieldLabels[field]} filter`,
                shortcuts.filter.keys
              ),
              hintEvents
            )
              .on("click", Message.Requested({ action: "filter" }))
              .children(
                h.span
                  .class("filter-chip-field")
                  .children(filterFieldLabels[field]),
                h.span
                  .class("filter-chip-values")
                  .children(
                    data.filters.values[field]
                      .map((value) =>
                        valueLabel(
                          field,
                          value,
                          { connections: data.connections },
                          data.all
                        )
                      )
                      .join(", ")
                  )
              ),
            withHint(
              h.button.class("filter-chip-remove").attrs({
                type: "button",
                "aria-label": `Remove the ${filterFieldLabels[field]} filter`,
              }),
              hint(
                `hint-remove-filter-${field}`,
                `Remove the ${filterFieldLabels[field]} filter`
              ),
              hintEvents
            ).on("click", Message.RemovedFilter({ field }))
          )
      ),
      ...filterActions(h, filtered && viewToSave(route, "") !== null, filtered)
    );

    const layoutProps = {
      groups: data.drawn,
      grouping: display.grouping,
      collapsed: collapses(display) ? display.collapsed : [],
      showAssignee: route._tag === "Source",
      snoozeLabel: (issue: Issue) =>
        Option.match(issue.snooze, {
          onNone: () => null,
          onSome: (snooze) => snoozeLabel(snooze, h.props.today),
        }),
      // Today lists only planned Issues, so the mark would say nothing there.
      planned: (issue: Issue) => !isToday && plannedIds.has(issue.id),
      focused: focused?.id ?? null,
      selected: (issue: Issue) => selectedIds.has(issue.id),
      selecting: selectedIds.size > 0,
      pages: model.pages,
      connectionLabel: labelOf,
      onClick: (id: IssueId, click: RowClick) =>
        Message.ClickedRow({ id, ...click }),
      onShowMore: (group: string) => Message.PressedShowMore({ group }),
      onToggleGroup: (group: string) => Message.ClickedGroup({ group }),
      onCheckGroup: (group: string) => Message.CheckedGroup({ group }),
      onHover: (target: IssueHover) => Message.EnteredIssue({ target }),
      onUnhover: (anchor: string) => Message.LeftIssue({ anchor }),
      // Due's title plans all of it, as `⇧D` does.
      groupActions: (group: IssueGroup) =>
        group.key === DUE_GROUP
          ? h.button
              .class("button button-quiet group-action")
              .attr("type", "button")
              .on("click", Message.Requested({ action: "planDue" }))
              .children(
                "Plan all",
                Keycaps(h, shortcuts.planDue.keys, h.props.mod)
              )
          : null,
    };

    const issuesWithMenu = IssueMenuArea(h, {
      layout: display.layout,
      layoutProps,
      issue: focused,
      open: model.issueMenu,
      route,
      data,
      targets,
      selected,
      mod: h.props.mod,
      onOpen: (rowId) => Message.OpenedIssueMenu({ rowId }),
      onClose: Message.ClosedIssueMenu(),
      onPick: (action) => Message.Requested({ action }),
    });

    const placeholder = () =>
      display.layout === "board" ? boardSkeleton(h) : skeleton(h);

    const body = AsyncResult.match(loaded, {
      onInitial: placeholder,
      onFailure: () =>
        h.p
          .class("alert view-note")
          .attr("role", "alert")
          .children(
            `Couldn’t load ${isToday ? "today’s Day Plan" : "your Issues"}. Reload to try again.`
          ),
      onSuccess: () => {
        if (data.total === 0) {
          if (filtered) {
            return h.div
              .class("empty")
              .children(
                h.h2
                  .class("empty-title")
                  .children("No Issues match these filters"),
                h.p
                  .class("muted")
                  .children(
                    `${openIssuesAre(openCount)} in this View. Change the filters or the search to see them.`
                  ),
                h.button
                  .class("button")
                  .attr("type", "button")
                  .on("click", Message.ClickedClearFilters())
                  .children("Clear filters")
              );
          }

          // Which empty state fits depends on the Connections and Sources,
          // so it waits for both. One that fails falls through.
          if (
            AsyncResult.isInitial(h.queries.connections) ||
            AsyncResult.isInitial(h.queries.sources)
          ) {
            return placeholder();
          }

          return emptyView(h, {
            route,
            source,
            connections: data.connections.length,
            followed: followedCount,
          });
        }

        return issuesWithMenu;
      },
    });

    const panelOpen = model.panel && focused !== undefined;

    // A modal menu makes the View behind it inert, the bars at the bottom too.
    const inert = model.menu === "none" ? undefined : "";

    return h.main
      .class("view")
      .attr("aria-labelledby", "view-title")
      .attr("data-layout", display.layout)
      .children(
        h.div
          .class("issue-layout")
          .attr("data-panel", panelOpen ? "open" : "closed")
          .attr("inert", inert)
          .children(
            h.div
              .class("issue-column")
              .attr(
                "style",
                keyWidthStyle(data.drawn.flatMap((group) => group.issues))
              )
              .children(
                header,
                ...viewNotes(h, source, model.notice),
                isToday
                  ? leftoverOffer(
                      h,
                      data.plan,
                      labelOf,
                      h.props.mod,
                      Message.Requested({ action: "carryOver" })
                    )
                  : toolbar,
                body
              ),
            panelOpen
              ? IssuePanel(h, {
                  key: focused.id,
                  props: {
                    issue: focused,
                    label: labelOf(focused),
                    compose: model.compose,
                    mod: h.props.mod,
                    planned: plannedIds.has(focused.id),
                    providerName: providerNameOf(data.connections, focused),
                  },
                  onEmit: {
                    Closed: () => Message.ClosedPanel(),
                    // The panel's buttons act on its own Issue.
                    Requested: ({ action }) =>
                      Message.Requested({ action, only: focused.id }),
                  },
                })
              : null
          ),
        model.menu === "status" && model.statusTargets.length > 0
          ? Backdrop(
              h,
              Message.ClosedMenu(),
              StatusMenu(h, {
                key: `status-${model.statusTargets.join(",")}`,
                props: {
                  issueIds: model.statusTargets,
                  current: currentStatusKey(
                    data.rows.filter((issue) =>
                      model.statusTargets.includes(issue.id)
                    )
                  ),
                },
                onEmit: {
                  Picked: ({ moves }) => Message.PickedStatus({ moves }),
                  Closed: () => Message.ClosedMenu(),
                },
              })
            )
          : null,
        model.menu === "assignee"
          ? assigneeMenu(h, model.assigneeTargets, data.rows)
          : null,
        snoozeMenu(h, {
          menu: model.menu,
          targets: model.snoozeTargets,
          typed: model.snoozeText,
          today: h.props.today,
        }),
        saveViewOverlay(h, {
          menu: model.menu,
          route,
          query: model.query,
          title: viewTitle(route, source),
        }),
        wrapUpOverlay(h, {
          menu: model.menu,
          route,
          issues: data.all,
          today: h.props.today,
        }),
        selected.length === 0
          ? null
          : selectionBar(h, {
              count: selected.length,
              allPlanned: selected.every((issue) => plannedIds.has(issue.id)),
              mod: h.props.mod,
              onRequest: (action) => Message.Requested({ action }),
            }).attr("inert", inert),
        model.menu === "filter"
          ? Backdrop(
              h,
              Message.ClosedMenu(),
              FilterMenu(h, {
                key: "filter",
                props: {
                  label: "Filter Issues",
                  placeholder: "Filter by Status, priority, Connection…",
                  items: filterOptions(data.all, data.filters, {
                    connections: data.connections,
                  }).map((option) => ({
                    value: `${option.field}:${option.value}`,
                    label: option.label,
                    group: filterFieldLabels[option.field],
                    hint: Option.getOrUndefined(
                      Option.map(option.count, String)
                    ),
                    icon: filterIcon(option, data.all),
                  })),
                  selected: null,
                  checked: filterFields.flatMap((field) =>
                    data.filters.values[field].map(
                      (value) => `${field}:${value}`
                    )
                  ),
                  emptyText: "No filter matches.",
                },
                onEmit: {
                  // Picking toggles a value and leaves the menu open, so
                  // several can be picked in a row; Esc closes it.
                  Picked: ({ value }) => Message.PickedFilter({ value }),
                  Closed: () => Message.ClosedMenu(),
                  // Only the palette looks items up as it filters.
                  Filtered: Function.constUndefined,
                },
              })
            )
          : null,
        toastLayer(h, model.toast, model.flash, h.props.mod)?.attr(
          "inert",
          inert
        ) ?? null,
        ...announcements(h, {
          toast: model.toast,
          flash: model.flash,
          notice: model.notice,
          selected: selected.length,
        }),
        ...hoverLayer(h, {
          hint: model.hint.shown,
          hintWarm: model.hint.warm,
          preview: model.preview.shown,
          issues: data.rows,
          menuOpen: model.menu,
          issueMenu: model.issueMenu,
          panelOpen,
          focused,
          labelOf,
          planned: (issue) => plannedIds.has(issue.id),
          mod: h.props.mod,
        })
      );
  },
});

export const IssuesView = IssuesViewNoDeps.pipe(
  Component.provide(ListIssues.layer),
  Component.provide(ListSources.layer),
  Component.provide(FollowSource.layer),
  Component.provide(SyncConnection.layer),
  Component.provide(ListConnections.layer),
  Component.provide(SetStatus.layer),
  Component.provide(SetAssignee.layer),
  Component.provide(RefreshIssue.layer),
  Component.provide(MarkRead.layer),
  Component.provide(SnoozeIssues.layer),
  Component.provide(RemindMe.layer),
  Component.provide(GetDayPlan.layer),
  Component.provide(SetDayPlan.layer)
);
