import type { Source } from "@padukan/domain";
import { Issue, SavedView } from "@padukan/domain";
import { Effect, Function, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlKeyboard } from "effect/ui/html";

import { ListSavedViews } from "#api/queries/list-saved-views";
import { ListSources } from "#api/queries/list-sources";
import { SearchIssues } from "#api/queries/search-issues";
import { loadRecentIssues } from "#domain/recent-issues";
import { savedViewBaseLabel } from "#domain/saved-view";
import { FilterMenu, FilterMenuItem, filterItems } from "#kit/filter-menu";

/** Typed text shorter than this finds commands only. */
const MIN_SEARCH = 2;

/** How long typing pauses before the palette asks the Worker for Issues. */
const SEARCH_DEBOUNCE = "150 millis";

const ISSUE_PREFIX = "issue:";

/** A command whose value starts with this opens the page it names. */
export const PAGE_PREFIX = "page:";

/** A pick on the Sources page: `source:<id>`. */
export const SOURCE_PREFIX = "source:";

/** The page the palette builds itself, from the User's Sources. */
export const SOURCES_PAGE = "sources";

/** A pick that opens a Saved View: `view:<id>`. */
const SAVED_VIEW_PREFIX = "view:";

/** A pick on the Delete Saved View page: `deleteView:<id>`. */
const DELETE_VIEW_PREFIX = "deleteView:";

const DELETE_VIEWS_PAGE = "deleteSavedView";

/**
 * A page of the palette, opened by the command `page:<id>`, such as
 * "Group by…". `selected` is the current value, which the page opens on.
 */
export const PalettePage = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  items: Schema.Array(FilterMenuItem),
  selected: Schema.NullOr(Schema.String),
});

export type PalettePage = typeof PalettePage.Type;

/** The Worker's search for the typed text, or nothing while it's too short. */
export const searchArgs = (filter: string) => {
  const q = filter.trim();

  return q.length < MIN_SEARCH ? undefined : { query: { q } };
};

/** One found Issue as a palette row: its key, title, Status and Source. */
export const issueItem = (issue: Issue, group = "Issues"): FilterMenuItem => ({
  value: `${ISSUE_PREFIX}${issue.id}`,
  prefix: issue.key,
  label: issue.title,
  hint: `${issue.status.name} · ${issue.sourceName}`,
  group,
});

/**
 * The items before the commands: the recently viewed Issues while too little
 * is typed to search, else none. The search finds them like any other.
 */
export const recentItems = (
  recent: readonly Issue[],
  filter: string
): readonly FilterMenuItem[] =>
  searchArgs(filter) === undefined
    ? recent.map((issue) => issueItem(issue, "Recent"))
    : [];

/** The Sources page: Followed Sources first, then the rest, by name. */
export const sourcesPage = (sources: readonly Source[]): PalettePage => ({
  id: SOURCES_PAGE,
  title: "Go to Source",
  items: sources
    .toSorted(
      (a, b) =>
        Number(b.followed) - Number(a.followed) || a.name.localeCompare(b.name)
    )
    .map((source) => ({
      value: `${SOURCE_PREFIX}${source.id}`,
      label: source.name,
      prefix: Option.getOrUndefined(source.key),
      hint: source.followed ? "Followed" : undefined,
      group: "Go to",
    })),
  selected: null,
});

/**
 * Each Saved View under Go to, after the other pages, and "Delete Saved
 * View…" after the General commands. With no Saved View, the commands as
 * they are.
 */
export const withSavedViews = (
  commands: readonly FilterMenuItem[],
  views: readonly SavedView[],
  sources: readonly Source[]
): readonly FilterMenuItem[] => {
  if (views.length === 0) {
    return commands;
  }

  const goTo = commands.findLastIndex((command) => command.group === "Go to");
  const at = goTo === -1 ? commands.length : goTo + 1;

  return [
    ...commands.slice(0, at),
    ...views.map((view) => ({
      value: `${SAVED_VIEW_PREFIX}${view.id}`,
      label: `Go to ${view.name}`,
      hint: savedViewBaseLabel(view, sources),
      group: "Go to",
    })),
    ...commands.slice(at),
    {
      value: `${PAGE_PREFIX}${DELETE_VIEWS_PAGE}`,
      label: "Delete Saved View…",
      group: "General",
    },
  ];
};

/** The Delete Saved View page: one item per Saved View. */
export const deleteViewsPage = (views: readonly SavedView[]): PalettePage => ({
  id: DELETE_VIEWS_PAGE,
  title: "Delete Saved View",
  items: views.map((view) => ({
    value: `${DELETE_VIEW_PREFIX}${view.id}`,
    label: view.name,
    group: "General",
  })),
  selected: null,
});

/**
 * The top level's items. While something is typed, each page's items
 * follow the command that opens it, so "group prio" finds "Group by
 * Priority" without opening the page.
 */
export const topItems = (
  commands: readonly FilterMenuItem[],
  pages: readonly PalettePage[],
  filter: string
): readonly FilterMenuItem[] =>
  filter.trim() === ""
    ? commands
    : commands.flatMap((command) => [
        command,
        ...(pages.find((page) => `${PAGE_PREFIX}${page.id}` === command.value)
          ?.items ?? []),
      ]);

/** What the palette says when nothing matches, or the search is still out. */
const emptyText = (
  searching: boolean,
  matches: AsyncResult.AsyncResult<readonly Issue[], unknown>
) => {
  if (searching && matches.waiting) {
    return "Searching Issues…";
  }

  if (searching && AsyncResult.isFailure(matches)) {
    return "No command matches, and Issues couldn’t be searched. Check your internet connection and try again.";
  }

  return "No command or Issue matches.";
};

/** What the Sources page says when it lists nothing. */
export const sourcesEmptyText = (
  sources: AsyncResult.AsyncResult<readonly Source[], unknown>
) => {
  if (AsyncResult.isFailure(sources)) {
    return "Couldn’t load your Sources. Check your internet connection and try again.";
  }

  return AsyncResult.isSuccess(sources)
    ? "Nothing matches."
    : "Loading Sources…";
};

/**
 * Said under the palette when the Issue search failed but commands still
 * match, so the empty text, which says so, doesn't show.
 */
const SEARCH_FAILED_TEXT =
  "Couldn’t search Issues. Check your internet connection and try again.";

export const CommandPaletteMessage = UiSchema.TaggedEnum({
  LoadedRecent: { issues: Schema.Array(Issue) },
  Filtered: { filter: Schema.String },
  Picked: { value: Schema.String },
  PressedBack: {},
  Closed: {},
});

export const CommandPaletteEvents = UiSchema.TaggedEnum({
  /** A command or a page's item, by its value. */
  Picked: { value: Schema.String },
  /** A found Issue. */
  PickedIssue: { issue: Issue },
  /** A Saved View to open. */
  PickedSavedView: { view: SavedView },
  /** A Saved View to delete, from the Delete Saved View page. */
  PickedDeleteSavedView: { view: SavedView },
  Closed: {},
});

/** The Issues whose details this browser opened last, as the palette opens. */
export const LoadRecent = Command.make(
  "web/LoadRecentIssues",
  { args: {} },
  () =>
    Effect.sync(() =>
      CommandPaletteMessage.LoadedRecent({ issues: loadRecentIssues() })
    )
);

/** On a page, `Backspace` in the empty input goes back to the top level. */
const backKeys = HtmlKeyboard.shortcuts([
  {
    key: "Backspace",
    message: CommandPaletteMessage.PressedBack(),
    whileTyping: true,
  },
]);

/**
 * The `⌘K` palette. It lists the commands it is given, grouped. A command
 * such as "Group by…" opens a page of choices in place; `Backspace` in the
 * empty input goes back. Once two letters are typed it also finds Issues in
 * every Connection by title or key, under the commands. Before that, it
 * lists the Issues whose details were opened last in this browser, first.
 * Picking an Issue opens it.
 */
export const CommandPaletteNoDeps = Html.component({
  name: "CommandPalette",
  props: Schema.Struct({
    commands: Schema.Array(FilterMenuItem),
    pages: Schema.Array(PalettePage),
  }),
  model: Schema.Struct({
    filter: Schema.String,
    /** The open page, or `null` at the top level. */
    page: Schema.NullOr(Schema.String),
    /** The recently viewed Issues, newest first. */
    recent: Schema.Array(Issue),
  }),
  message: CommandPaletteMessage,
  events: CommandPaletteEvents,
  queries: {
    matches: {
      query: SearchIssues,
      args: ($) =>
        $.model.page === null ? searchArgs($.model.filter) : undefined,
      debounce: SEARCH_DEBOUNCE,
    },
    sources: { query: ListSources, args: () => ({}) },
    views: { query: ListSavedViews, args: () => ({}) },
  },
}).make({
  init: ($) =>
    $.set({ filter: "", page: null, recent: [] }).run(LoadRecent.make({})),
  update: {
    LoadedRecent: ($, { issues }) => $.evolve({ recent: issues }),
    Filtered: ($, { filter }) => $.evolve({ filter }),
    Picked: ($, { value }) => {
      if (value.startsWith(PAGE_PREFIX)) {
        return $.evolve({ page: value.slice(PAGE_PREFIX.length), filter: "" });
      }

      const views = AsyncResult.isSuccess($.queries.views)
        ? $.queries.views.value
        : [];

      const view = views.find(
        (candidate) =>
          value === `${SAVED_VIEW_PREFIX}${candidate.id}` ||
          value === `${DELETE_VIEW_PREFIX}${candidate.id}`
      );

      if (view !== undefined) {
        return $.emit(
          value.startsWith(SAVED_VIEW_PREFIX)
            ? CommandPaletteEvents.PickedSavedView({ view })
            : CommandPaletteEvents.PickedDeleteSavedView({ view })
        );
      }

      if (!value.startsWith(ISSUE_PREFIX)) {
        return $.emit(CommandPaletteEvents.Picked({ value }));
      }

      const id = value.slice(ISSUE_PREFIX.length);

      const found = AsyncResult.isSuccess($.queries.matches)
        ? $.queries.matches.value
        : [];

      const issue = [...found, ...$.model.recent].find(
        (match) => match.id === id
      );

      return issue === undefined
        ? $.model
        : $.emit(CommandPaletteEvents.PickedIssue({ issue }));
    },
    PressedBack: ($) => $.evolve({ page: null, filter: "" }),
    Closed: ($) => $.emit(CommandPaletteEvents.Closed()),
  },
  view: (h, model) => {
    const { matches, sources } = h.queries;

    const sourceList = AsyncResult.isSuccess(sources) ? sources.value : [];

    const views = AsyncResult.isSuccess(h.queries.views)
      ? h.queries.views.value
      : [];

    const pages = [
      ...h.props.pages,
      sourcesPage(sourceList),
      deleteViewsPage(views),
    ];

    const commands = withSavedViews(h.props.commands, views, sourceList);

    const page =
      model.page === null
        ? undefined
        : pages.find((candidate) => candidate.id === model.page);

    const onEmit = {
      Picked: ({ value }: { readonly value: string }) =>
        CommandPaletteMessage.Picked({ value }),
      Closed: () => CommandPaletteMessage.Closed(),
      Filtered: ({ filter }: { readonly filter: string }) =>
        CommandPaletteMessage.Filtered({ filter }),
    };

    if (page !== undefined) {
      return h.div
        .class("palette")
        .on("keydown", model.filter === "" ? backKeys : Function.constUndefined)
        .children(
          // Keyed by page, so each opens with an empty filter and focus.
          FilterMenu(h, {
            key: `palette-${page.id}`,
            props: {
              label: page.title,
              crumb: page.title,
              placeholder: `${page.title}…`,
              // The page's title says what the items are; their group
              // only places them when the top level shows them.
              items: page.items.map(({ group: _group, ...item }) => item),
              selected: page.selected,
              emptyText:
                page.id === SOURCES_PAGE
                  ? sourcesEmptyText(sources)
                  : "Nothing matches.",
            },
            onEmit,
          })
        );
    }

    const searching = searchArgs(model.filter) !== undefined;

    // While the next search runs, the last one's Issues stay, narrowed by
    // what is typed now.
    const found =
      searching && AsyncResult.isSuccess(matches)
        ? matches.value.map((issue) => issueItem(issue))
        : [];

    const items = [
      ...recentItems(model.recent, model.filter),
      ...topItems(commands, pages, model.filter),
      ...found,
    ];

    // The menu filters the items itself, so this counts what it will show.
    const searchFailed =
      searching &&
      AsyncResult.isFailure(matches) &&
      filterItems(items, model.filter).length > 0;

    return h.div.class("palette").children(
      FilterMenu(h, {
        key: "palette",
        props: {
          label: "Command palette",
          placeholder: "Type a command or search Issues…",
          items,
          selected: null,
          emptyText: emptyText(searching, matches),
          // The palette is for typing: a command's name or an Issue's.
          focusInputOnTouch: true,
        },
        onEmit,
      }),
      // Stays mounted, so the failure is announced when it appears.
      h.p
        .class("palette-notice")
        .attr("role", "status")
        .children(searchFailed ? SEARCH_FAILED_TEXT : "")
    );
  },
});

export const CommandPalette = CommandPaletteNoDeps.pipe(
  Component.provide(SearchIssues.layer),
  Component.provide(ListSavedViews.layer),
  Component.provide(ListSources.layer)
);
