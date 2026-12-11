import type { Connection, Issue } from "@padukan/domain";
import { IssueId, Status } from "@padukan/domain";
import { Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, Subscription, UiSchema } from "effect/ui";
import {
  Html,
  HtmlCommand,
  HtmlKeyboard,
  HtmlSubscription,
} from "effect/ui/html";

import { ListConnections } from "#api/queries/list-connections";
import { ListMyIssues } from "#api/queries/list-my-issues";
import { SetStatus } from "#api/set-status";
import {
  FocusedIssue,
  IssueBoardView,
  IssueListView,
} from "#components/issue-layouts";
import { IssuePanel } from "#components/issue-panel";
import { StatusMenu } from "#components/status-menu";
import { OpenInNewTab } from "#domain/browser";
import type { FilterField, IssueFilters, IssueGroup } from "#domain/issue-view";
import {
  connectionLabel,
  Display,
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
  Layout,
  layoutLabels,
  moveHorizontally,
  moveVertically,
  noFilters,
  Ordering,
  orderingLabels,
  toggleFilter,
  valueLabel,
} from "#domain/issue-view";
import { ModKey, shortcuts } from "#domain/shortcut";
import { isOpenCategory } from "#domain/status";
import { Backdrop } from "#kit/backdrop";
import { FilterMenu } from "#kit/filter-menu";
import { Keycaps } from "#kit/keycaps";
import { SelectField } from "#kit/select";
import { AppRoute, MyIssuesRoute } from "#routes";

/** An Action on the focused Issue, or on the View, from a key or the palette. */
export const IssueAction = Schema.Literals([
  "detail",
  "status",
  "comment",
  "open",
  "filter",
  "search",
  "clearFilters",
]);

export type IssueAction = typeof IssueAction.Type;

/** A palette pick for My Issues. `seq` changes on every pick, so a repeat counts. */
export const IssueRequest = Schema.Struct({
  action: IssueAction,
  seq: Schema.Int,
});

/** A Status change, kept for the message that offers Undo or Retry. */
const StatusChange = Schema.Struct({
  issueId: IssueId,
  key: Schema.String,
  from: Status,
  to: Status,
});

type StatusChange = typeof StatusChange.Type;

const Toast = Schema.Struct({
  kind: Schema.Literals(["moved", "failed"]),
  change: StatusChange,
});

/** The menus that make the View behind them inert. */
const Menu = Schema.Literals(["none", "status", "filter"]);

/** The display Select that is open, if any. */
const OpenSelect = Schema.Literals(["none", "grouping", "ordering"]);

export const MyIssuesMessage = UiSchema.TaggedEnum({
  PressedNext: {},
  PressedPrevious: {},
  PressedLeft: {},
  PressedRight: {},
  PressedEscape: {},
  PressedToggleLayout: {},
  Requested: { action: IssueAction },
  ClickedRow: { id: IssueId },
  ScrolledToFocus: {},
  MovedFocus: {},
  PickedStatus: { status: Status },
  ClosedMenu: {},
  ClosedPanel: {},
  ChangedStatus: { change: StatusChange },
  FailedStatus: { change: StatusChange },
  PressedUndo: {},
  PressedRetry: {},
  DismissedToast: {},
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
});

const Message = MyIssuesMessage;

export const MyIssuesEvents = UiSchema.TaggedEnum({
  ChangedDisplay: { display: Display },
});

const SearchInput = Html.ref("IssueSearch", "input");

// Filters live in the URL, so a filtered View can be bookmarked or linked.

const filtersOf = (route: MyIssuesRoute, text: string): IssueFilters => ({
  text,
  values: {
    category: route.search.category ?? [],
    status: route.search.status ?? [],
    priority: route.search.priority ?? [],
    connection: route.search.connection ?? [],
    source: route.search.source ?? [],
  },
});

const orUndefined = (values: readonly string[]) =>
  values.length === 0 ? undefined : values;

const writeFilters = (route: MyIssuesRoute, filters: IssueFilters) =>
  Router.patchSearch(AppRoute, route, {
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

interface ViewData {
  readonly all: readonly Issue[];
  readonly connections: readonly Connection[];
  readonly filters: IssueFilters;
  readonly groups: readonly IssueGroup[];
  readonly rows: readonly Issue[];
}

/** Everything a render and an update derive from the queries and the URL. */
const viewData = (
  issues: AsyncResult.AsyncResult<readonly Issue[], unknown>,
  connectionsResult: AsyncResult.AsyncResult<readonly Connection[], unknown>,
  route: MyIssuesRoute,
  query: string,
  display: Display
): ViewData => {
  const all = AsyncResult.isSuccess(issues) ? issues.value : [];

  const connections = AsyncResult.isSuccess(connectionsResult)
    ? connectionsResult.value
    : [];

  const filters = filtersOf(route, query);

  const groups = groupIssues(
    filterIssues(all, filters),
    display,
    { connections },
    { keepEmptyCategories: display.layout === "board" }
  );

  return {
    all,
    connections,
    filters,
    groups,
    rows: groups.flatMap((group) => group.issues),
  };
};

/** The focused Issue, or the first one when nothing is focused yet. */
const focusedIssue = (data: ViewData, focused: IssueId | null) =>
  data.rows.find((issue) => issue.id === focused) ?? data.rows[0];

const scroll = HtmlCommand.scrollIntoView(
  FocusedIssue,
  () => Message.ScrolledToFocus(),
  { block: "nearest", inline: "nearest" }
);

/** Asks the Provider for the change. The row already shows it. */
const changeStatus = (change: StatusChange) =>
  SetStatus.make({
    params: { id: change.issueId },
    payload: { status: change.to },
  }).pipe(
    Command.match({
      onSuccess: () => Message.ChangedStatus({ change }),
      onFailure: () => Message.FailedStatus({ change }),
    })
  );

const reverse = (change: StatusChange): StatusChange => ({
  ...change,
  from: change.to,
  to: change.from,
});

/**
 * Where focus goes when an Issue leaves the View: the next Issue in its
 * group (its column on a Board), else the next one in the View.
 */
const focusAfter = (data: ViewData, leaving: IssueId): IssueId | null => {
  const group = data.groups.find((g) =>
    g.issues.some((issue) => issue.id === leaving)
  );

  const inGroup =
    group === undefined || group.issues.length < 2
      ? null
      : focusAfterLeaving(group.issues, leaving);

  return inGroup ?? focusAfterLeaving(data.rows, leaving);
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

/** How long "Moved …" stays: long enough to read it and press Undo. */
const TOAST_FOR = "8 seconds";

const toastText = (toast: typeof Toast.Type) =>
  toast.kind === "moved"
    ? `Moved ${toast.change.key} to ${toast.change.to.name}.`
    : `Couldn't move ${toast.change.key} to ${toast.change.to.name}. It is back in ${toast.change.from.name}.`;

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

/**
 * My Issues: open Issues assigned to the User in every Connection, as a
 * List or a Board, grouped, ordered and filtered. There is always exactly
 * one focused Issue. `j`/`k` move it (and `h`/`l` across a Board's
 * columns), `Enter` opens the detail panel, `s` changes Status, `m` writes
 * a Comment, `o` opens the Issue in its Provider, `f` filters, `/`
 * searches and `v` switches between List and Board.
 */
export const MyIssuesNoDeps = Html.component({
  name: "MyIssues",
  props: Schema.Struct({
    active: Schema.Boolean,
    mod: ModKey,
    request: Schema.NullOr(IssueRequest),
    route: MyIssuesRoute,
    display: Display,
  }),
  model: Schema.Struct({
    focused: Schema.NullOr(IssueId),
    panel: Schema.Boolean,
    /** Bumped by `m`, so the panel focuses its Comment box again. */
    compose: Schema.Int,
    menu: Menu,
    select: OpenSelect,
    toast: Schema.NullOr(Toast),
    /** Search text. Kept here, not in the URL, so typing never lags. */
    query: Schema.String,
    /** Pages shown per group, past the first. */
    pages: Schema.Record(Schema.String, Schema.Int),
  }),
  message: MyIssuesMessage,
  events: MyIssuesEvents,
  queries: {
    issues: { query: ListMyIssues, args: () => ({}) },
    connections: { query: ListConnections, args: () => ({}) },
  },
}).make({
  init: () => ({
    focused: null,
    panel: false,
    compose: 0,
    menu: "none" as const,
    select: "none" as const,
    toast: null,
    query: "",
    pages: {},
  }),
  onPropsChange: (props, previous) =>
    props.request !== null && props.request.seq !== previous.request?.seq
      ? Message.Requested({ action: props.request.action })
      : undefined,
  update: {
    PressedNext: ($) => {
      const data = viewData(
        $.queries.issues,
        $.queries.connections,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const next = moveVertically(
        data.groups,
        $.model.focused,
        $.props.display.layout,
        1
      );

      return next === null
        ? $.model
        : $.evolve({ focused: next.id, compose: 0 }).run(scroll);
    },
    PressedPrevious: ($) => {
      const data = viewData(
        $.queries.issues,
        $.queries.connections,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const previous = moveVertically(
        data.groups,
        $.model.focused,
        $.props.display.layout,
        -1
      );

      return previous === null
        ? $.model
        : $.evolve({ focused: previous.id, compose: 0 }).run(scroll);
    },
    PressedLeft: ($) => {
      const data = viewData(
        $.queries.issues,
        $.queries.connections,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const left = moveHorizontally(data.groups, $.model.focused, -1);

      return left === null
        ? $.model
        : $.evolve({ focused: left.id, compose: 0 }).run(scroll);
    },
    PressedRight: ($) => {
      const data = viewData(
        $.queries.issues,
        $.queries.connections,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const right = moveHorizontally(data.groups, $.model.focused, 1);

      return right === null
        ? $.model
        : $.evolve({ focused: right.id, compose: 0 }).run(scroll);
    },
    PressedEscape: ($) => $.evolve({ panel: false, compose: 0 }),
    PressedToggleLayout: ($) =>
      $.emit(
        MyIssuesEvents.ChangedDisplay({
          display: {
            ...$.props.display,
            layout: $.props.display.layout === "list" ? "board" : "list",
          },
        })
      ),
    Requested: ($, { action }) => {
      switch (action) {
        case "filter": {
          return $.evolve({ menu: "filter", select: "none" });
        }

        case "search": {
          return $.run(
            HtmlCommand.focus(SearchInput, () => Message.MovedFocus())
          );
        }

        case "clearFilters": {
          return $.evolve({ query: "" }).run(
            writeFilters($.props.route, noFilters)
          );
        }

        case "detail":
        case "status":
        case "comment":
        case "open": {
          const data = viewData(
            $.queries.issues,
            $.queries.connections,
            $.props.route,
            $.model.query,
            $.props.display
          );

          const issue = focusedIssue(data, $.model.focused);

          if (issue === undefined) {
            return $.model;
          }

          const focused = $.evolve({ focused: issue.id });

          if (action === "detail") {
            return focused.evolve({ panel: true });
          }

          if (action === "status") {
            return focused.evolve({ menu: "status", select: "none" });
          }

          if (action === "comment") {
            return focused.evolve({ panel: true, compose: (n) => n + 1 });
          }

          return focused.run(OpenInNewTab.make({ url: issue.url }));
        }

        default: {
          return action satisfies never;
        }
      }
    },
    // A click or tap opens the panel, so touch reaches it without Enter.
    ClickedRow: ($, { id }) => $.evolve({ focused: id, panel: true }),
    ScrolledToFocus: ($) => $.model,
    MovedFocus: ($) => $.model,
    PickedStatus: ($, { status }) => {
      const data = viewData(
        $.queries.issues,
        $.queries.connections,
        $.props.route,
        $.model.query,
        $.props.display
      );

      const issue = focusedIssue(data, $.model.focused);
      const closed = $.evolve({ menu: "none" });

      if (
        issue === undefined ||
        issue.status.externalId === status.externalId
      ) {
        return closed;
      }

      const change = {
        issueId: issue.id,
        key: issue.key,
        from: issue.status,
        to: status,
      };

      return closed
        .evolve({
          toast: null,
          focused: isOpenCategory(status.category)
            ? issue.id
            : focusAfter(data, issue.id),
        })
        .run(changeStatus(change), scroll);
    },
    ClosedMenu: ($) => $.evolve({ menu: "none" }),
    ClosedPanel: ($) => $.evolve({ panel: false, compose: 0 }),
    ChangedStatus: ($, { change }) =>
      $.evolve({ toast: { kind: "moved", change } }),
    // The patch has dropped, so the row is back. So is focus.
    FailedStatus: ($, { change }) =>
      $.evolve({
        toast: { kind: "failed", change },
        focused: change.issueId,
      }).run(scroll),
    PressedUndo: ($) => {
      const { toast } = $.model;

      if (toast === null) {
        return $.model;
      }

      const change = reverse(toast.change);

      return $.evolve({
        toast: null,
        focused: change.issueId,
      }).run(changeStatus(change), scroll);
    },
    PressedRetry: ($) => {
      const { toast } = $.model;

      if (toast === null) {
        return $.model;
      }

      const data = viewData(
        $.queries.issues,
        $.queries.connections,
        $.props.route,
        $.model.query,
        $.props.display
      );

      return $.evolve({
        toast: null,
        focused: isOpenCategory(toast.change.to.category)
          ? toast.change.issueId
          : focusAfter(data, toast.change.issueId),
      }).run(changeStatus(toast.change));
    },
    DismissedToast: ($) => $.evolve({ toast: null }),
    TypedSearch: ($, { text }) => $.evolve({ query: text }),
    PressedLeaveSearch: ($) =>
      $.run(HtmlCommand.blur(SearchInput, () => Message.MovedFocus())),
    ClickedClearSearch: ($) =>
      $.evolve({ query: "" }).run(
        HtmlCommand.focus(SearchInput, () => Message.MovedFocus())
      ),
    PickedFilter: ($, { value }) => {
      const picked = splitFilterValue(value);

      if (picked === null) {
        return $.model;
      }

      return $.run(
        writeFilters(
          $.props.route,
          toggleFilter(
            filtersOf($.props.route, $.model.query),
            picked.field,
            picked.value
          )
        )
      );
    },
    RemovedFilter: ($, { field }) => {
      const filters = filtersOf($.props.route, $.model.query);

      return $.run(
        writeFilters($.props.route, {
          ...filters,
          values: { ...filters.values, [field]: [] },
        })
      );
    },
    ClickedClearFilters: ($) =>
      $.evolve({ query: "" }).run(writeFilters($.props.route, noFilters)),
    PatchedSearch: ($) => $.model,
    PickedLayout: ($, { layout }) =>
      $.emit(
        MyIssuesEvents.ChangedDisplay({
          display: { ...$.props.display, layout },
        })
      ),
    ToggledSelect: ($, { select }) => $.evolve({ select }),
    PickedGrouping: ($, { grouping }) =>
      $.evolve({ select: "none" }).emit(
        MyIssuesEvents.ChangedDisplay({
          display: { ...$.props.display, grouping },
        })
      ),
    PickedOrdering: ($, { ordering }) =>
      $.evolve({ select: "none" }).emit(
        MyIssuesEvents.ChangedDisplay({
          display: { ...$.props.display, ordering },
        })
      ),
    PressedShowMore: ($, { group }) =>
      $.evolve({
        pages: (pages) => ({ ...pages, [group]: (pages[group] ?? 1) + 1 }),
      }),
  },
  subscriptions: ({ props, model }) => [
    // A confirmation leaves on its own; a failure stays until handled.
    ...(model.toast?.kind === "moved"
      ? [
          Subscription.make(
            `toast-${model.toast.change.issueId}-${model.toast.change.to.externalId}`,
            Stream.tick(TOAST_FOR).pipe(
              Stream.drop(1),
              Stream.take(1),
              Stream.map(() => Message.DismissedToast())
            )
          ),
        ]
      : []),
    ...(props.active && model.menu === "none" && model.select === "none"
      ? [
          HtmlSubscription.keySequences([
            { key: "j", message: Message.PressedNext() },
            { key: "ArrowDown", message: Message.PressedNext() },
            { key: "k", message: Message.PressedPrevious() },
            { key: "ArrowUp", message: Message.PressedPrevious() },
            ...(props.display.layout === "board"
              ? [
                  { key: "h", message: Message.PressedLeft() },
                  { key: "ArrowLeft", message: Message.PressedLeft() },
                  { key: "l", message: Message.PressedRight() },
                  { key: "ArrowRight", message: Message.PressedRight() },
                ]
              : []),
            { key: "o", message: Message.Requested({ action: "open" }) },
            { key: "Enter", message: Message.Requested({ action: "detail" }) },
            { key: "s", message: Message.Requested({ action: "status" }) },
            { key: "m", message: Message.Requested({ action: "comment" }) },
            { key: "f", message: Message.Requested({ action: "filter" }) },
            { key: "/", message: Message.Requested({ action: "search" }) },
            { key: "v", message: Message.PressedToggleLayout() },
            ...(model.panel
              ? [{ key: "Escape", message: Message.PressedEscape() }]
              : []),
            ...(model.toast === null
              ? []
              : [
                  {
                    key: "z",
                    message:
                      model.toast.kind === "failed"
                        ? Message.PressedRetry()
                        : Message.PressedUndo(),
                  },
                ]),
          ]),
        ]
      : []),
  ],
  view: (h, model) => {
    const { display, route } = h.props;

    const data = viewData(
      h.queries.issues,
      h.queries.connections,
      route,
      model.query,
      display
    );

    const labels = new Map(
      data.connections.map((c) => [c.id, connectionLabel(c)])
    );

    const labelOf = (issue: Issue) => labels.get(issue.connectionId) ?? "";
    const focused = focusedIssue(data, model.focused);
    const filtered = hasFilters(data.filters);

    const openCount = data.all.filter((issue) =>
      isOpenCategory(issue.status.category)
    ).length;

    const header = h.header.class("view-header").children(
      h.div
        .class("view-heading")
        .children(
          h.h1
            .class("view-title")
            .attr("id", "view-title")
            .children("My Issues"),
          AsyncResult.isSuccess(h.queries.issues)
            ? h.span
                .class("view-count")
                .children(
                  filtered
                    ? `${data.rows.length} of ${openCount}`
                    : String(openCount)
                )
            : null
        ),
      h.div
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
                h.button
                  .key(layout)
                  .class("segmented-button")
                  .attrs({
                    type: "button",
                    "aria-pressed": `${display.layout === layout}`,
                    title: `${layoutLabels[layout]} (v)`,
                  })
                  .on("click", Message.PickedLayout({ layout }))
                  .children(
                    h.span
                      .class(`layout-icon layout-icon-${layout}`)
                      .attr("aria-hidden", "true"),
                    layoutLabels[layout]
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
          : h.button
              .class("search-clear")
              .attrs({ type: "button", "aria-label": "Clear search" })
              .on("click", Message.ClickedClearSearch())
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
            h.button
              .class("filter-chip-body")
              .attrs({
                type: "button",
                "aria-label": `Change the ${filterFieldLabels[field]} filter`,
              })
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
            h.button
              .class("filter-chip-remove")
              .attrs({
                type: "button",
                "aria-label": `Remove the ${filterFieldLabels[field]} filter`,
              })
              .on("click", Message.RemovedFilter({ field }))
          )
      ),
      filtered
        ? h.button
            .class("link-button")
            .attr("type", "button")
            .on("click", Message.ClickedClearFilters())
            .children("Clear filters")
        : null
    );

    const layoutProps = {
      groups: data.groups,
      grouping: display.grouping,
      focused: focused?.id ?? null,
      pages: model.pages,
      connectionLabel: labelOf,
      onClick: (id: IssueId) => Message.ClickedRow({ id }),
      onShowMore: (group: string) => Message.PressedShowMore({ group }),
    };

    const body = AsyncResult.match(h.queries.issues, {
      onInitial: () => skeleton(h),
      onFailure: () =>
        h.p
          .class("alert view-note")
          .attr("role", "alert")
          .children("Couldn't load your Issues. Reload to try again."),
      onSuccess: () => {
        if (data.rows.length === 0) {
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
                    `${openCount} open Issues are assigned to you. Change the filters or the search to see them.`
                  ),
                h.button
                  .class("button")
                  .attr("type", "button")
                  .on("click", Message.ClickedClearFilters())
                  .children("Clear filters")
              );
          }

          return data.connections.length === 0
            ? h.div
                .class("empty")
                .children(
                  h.h2.class("empty-title").children("Connect a workspace"),
                  h.p
                    .class("muted")
                    .children(
                      "Padukan lists the Issues assigned to you in every Connection. Connect a Linear workspace to start."
                    ),
                  h.a
                    .class("button button-primary")
                    .attr("href", AppRoute.Connections.href({}))
                    .children("Connect a Linear workspace")
                )
            : h.div
                .class("empty")
                .children(
                  h.h2
                    .class("empty-title")
                    .children("Nothing open is assigned to you"),
                  h.p
                    .class("muted")
                    .children(
                      "New Issues show up here within a minute of being assigned to you."
                    )
                );
        }

        return display.layout === "board"
          ? IssueBoardView(h, layoutProps)
          : IssueListView(h, layoutProps);
      },
    });

    const panelOpen = model.panel && focused !== undefined;

    return h.main
      .class("view")
      .attr("aria-labelledby", "view-title")
      .attr("data-layout", display.layout)
      .children(
        h.div
          .class("issue-layout")
          .attr("data-panel", panelOpen ? "open" : "closed")
          // A modal menu makes the View behind it inert.
          .attr("inert", model.menu === "none" ? undefined : "")
          .children(
            h.div.class("issue-column").children(header, toolbar, body),
            panelOpen
              ? IssuePanel(h, {
                  key: focused.id,
                  props: {
                    issue: focused,
                    label: labelOf(focused),
                    compose: model.compose,
                    mod: h.props.mod,
                  },
                  onEmit: { Closed: () => Message.ClosedPanel() },
                })
              : null
          ),
        model.menu === "status" && focused !== undefined
          ? Backdrop(
              h,
              Message.ClosedMenu(),
              StatusMenu(h, {
                key: `status-${focused.id}`,
                props: {
                  issueId: focused.id,
                  current: focused.status.externalId,
                },
                onEmit: {
                  Picked: ({ status }) => Message.PickedStatus({ status }),
                  Closed: () => Message.ClosedMenu(),
                },
              })
            )
          : null,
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
                    hint: String(option.count),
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
                },
              })
            )
          : null,
        model.toast === null
          ? null
          : h.div
              .class("toast")
              .attrs({
                role: model.toast.kind === "failed" ? "alert" : "status",
                "data-kind": model.toast.kind,
              })
              .children(
                h.span.class("toast-text").children(toastText(model.toast)),
                h.button
                  .class("button button-quiet toast-action")
                  .attr("type", "button")
                  .on(
                    "click",
                    model.toast.kind === "failed"
                      ? Message.PressedRetry()
                      : Message.PressedUndo()
                  )
                  .children(
                    model.toast.kind === "failed" ? "Retry" : "Undo",
                    Keycaps(h, shortcuts.undo.keys, h.props.mod)
                  ),
                h.button
                  .class("button button-quiet")
                  .attr("type", "button")
                  .on("click", Message.DismissedToast())
                  .children("Dismiss")
              )
      );
  },
});

export const MyIssues = MyIssuesNoDeps.pipe(
  Component.provide(ListMyIssues.layer),
  Component.provide(ListConnections.layer),
  Component.provide(SetStatus.layer)
);
