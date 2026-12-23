import { Issue, PlanDate, SavedView, SourceId, User } from "@padukan/domain";
import { Effect, Option, Schema, Stream } from "effect";
import {
  Command,
  Component,
  Head,
  Mount,
  Router,
  Subscription,
  UiSchema,
} from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";

import { DeleteSavedView } from "#api/saved-views";
import { SignOut } from "#api/sign-out";
import { AccessTokensPage } from "#components/access-tokens-page";
import {
  CommandPalette,
  PAGE_PREFIX,
  SOURCE_PREFIX,
  SOURCES_PAGE,
} from "#components/command-palette";
import type { PalettePage } from "#components/command-palette";
import { ConnectionPage } from "#components/connection-page";
import { ConnectionsPage } from "#components/connections-page";
import { CreateIssueDialog } from "#components/create-issue-dialog";
import { FollowedSourcesNav } from "#components/followed-sources-nav";
import { IssueReveal, IssueRequest, IssuesView } from "#components/issues-view";
import { NotificationsPage } from "#components/notifications-page";
import { SavedViewsNav } from "#components/saved-views-nav";
import { SourcesPage } from "#components/sources-page";
import { SyncDriver } from "#components/sync-driver";
import { UnreadCount } from "#components/unread-count";
import {
  OpenInNewTab,
  RestoreFocus,
  SaveDisplay,
  SkipLink,
} from "#domain/browser";
import { localPlanDate } from "#domain/day-plan";
import {
  Display,
  Grouping,
  groupingLabels,
  Layout,
  layoutLabels,
  Ordering,
  orderingLabels,
} from "#domain/issue-view";
import { savedViewRoute } from "#domain/saved-view";
import {
  formatKeys,
  ModKey,
  shortcutGroups,
  shortcuts,
} from "#domain/shortcut";
import type { Shortcut, ShortcutGroup } from "#domain/shortcut";
import { isOpenCategory } from "#domain/status";
import { Backdrop } from "#kit/backdrop";
import type { FilterMenuItem } from "#kit/filter-menu";
import type { HintEvents } from "#kit/hover";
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
  hoverLeft,
  noHover,
  withHint,
} from "#kit/hover";
import { Keycaps } from "#kit/keycaps";
import { AppRoute, IssuesRoute, MyIssuesRoute } from "#routes";
import type { IssuesRoute as IssuesRouteType } from "#routes";

const Overlay = Schema.Literals(["none", "palette", "help", "create"]);

const AppNavigation = Router.navigable(AppRoute);

export const ShellMessage = UiSchema.TaggedEnum({
  PressedOpenPalette: {},
  PressedOpenHelp: {},
  PressedToggleNav: {},
  PressedCloseNav: {},
  ClickedNavLink: {},
  ChangedPointer: { touch: Schema.Boolean },
  ChangedNarrow: { narrow: Schema.Boolean },
  PressedClose: {},
  PressedGoToMyIssues: {},
  PressedGoToUnassigned: {},
  PressedGoToToday: {},
  PressedGoToSnoozed: {},
  PressedGoToNeedsReply: {},
  PressedGoToSources: {},
  PressedGoToConnections: {},
  PressedGoToMcp: {},
  PressedGoToNotifications: {},
  PressedCreate: {},
  CreatedIssue: { issue: Issue, sourceId: Schema.String },
  PickedPaletteCommand: { value: Schema.String },
  PickedPaletteIssue: { issue: Issue },
  PickedSavedView: { view: SavedView },
  PickedDeleteSavedView: { view: SavedView },
  DeletedSavedView: { name: Schema.String },
  FailedDeleteSavedView: { name: Schema.String },
  ClosedPalette: {},
  ClickedSignOut: {},
  FailedSignOut: {},
  MovedFocus: {},
  ChangedDisplay: { display: Display },
  ChangedRoute: { route: AppRoute, previous: AppRoute },
  ChangedViewMenu: { open: Schema.Boolean },
  TickedClock: { today: PlanDate },
  EnteredHint: { hint: Hint },
  LeftHint: { anchor: Schema.String },
  ElapsedHint: {},
  CooledHint: {},
  PlacedHint: {},
});

const hintEvents: HintEvents<typeof ShellMessage.Type> = {
  enter: (item) => ShellMessage.EnteredHint({ hint: item }),
  leave: (anchor) => ShellMessage.LeftHint({ anchor }),
};

const HelpDialog = Html.ref("HelpDialog", "section");

const NavDrawer = Html.ref("NavDrawer", "div");

const NavToggle = Html.ref("NavToggle", "button");

/** The drawer takes focus as it opens, so Tab and a screen reader start in it. */
const focusNav = HtmlCommand.focus(NavDrawer, () => ShellMessage.MovedFocus());

/** Closing the drawer hands focus back to the button that opened it. */
const focusNavToggle = HtmlCommand.focus(NavToggle, () =>
  ShellMessage.MovedFocus()
);

/** Where the sidebar becomes a top bar and a drawer, as in `styles.css`. */
const NARROW = "(max-width: 720px)";

/** A finger, not a mouse, is the main pointer. */
const TOUCH = "(pointer: coarse)";

/** Help has no field, so focus moves onto the dialog itself. */
const focusHelp = HtmlCommand.focus(HelpDialog, () =>
  ShellMessage.MovedFocus()
);

const restoreFocus = RestoreFocus.make({});

const PaletteCommand = Schema.Literals([
  "createIssue",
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
  "collapseGroup",
  "expandGroups",
  "goToMyIssues",
  "goToUnassigned",
  "goToToday",
  "goToSnoozed",
  "goToNeedsReply",
  "goToSources",
  "goToConnections",
  "goToMcp",
  "goToNotifications",
  "help",
  "signOut",
]);

type PaletteCommand = typeof PaletteCommand.Type;

/** Palette commands that only open a page. */
const PageCommand = Schema.Literals([
  "goToUnassigned",
  "goToToday",
  "goToSnoozed",
  "goToNeedsReply",
  "goToSources",
  "goToConnections",
  "goToMcp",
  "goToNotifications",
]);

const isPageCommand = Schema.is(PageCommand);

const isPaletteCommand = Schema.is(PaletteCommand);

/**
 * Where a palette command applies: everywhere, in any Issues View, in the
 * Views that filter (all but Today), or in Today only.
 */
type PaletteScope = "always" | "issues" | "filtered" | "today";

interface PaletteCommandEntry {
  readonly value: PaletteCommand;
  readonly label: string;
  readonly shortcut: Shortcut | undefined;
  readonly group: ShortcutGroup;
  readonly scope: PaletteScope;
  /** It acts on the focused Issue, which a touch screen doesn't show. */
  readonly focused: boolean;
}

/** A command with a shortcut sits in the shortcut's group, as in help. */
const fromShortcut = (
  value: PaletteCommand,
  shortcut: Shortcut,
  scope: PaletteScope
): PaletteCommandEntry => ({
  value,
  label: shortcut.label,
  shortcut,
  group: shortcut.group,
  scope,
  focused: shortcut.group === "Focused Issue",
});

const VIEW_GROUP: ShortcutGroup = "View";
const GO_TO_GROUP: ShortcutGroup = "Go to";
const GENERAL_GROUP: ShortcutGroup = "General";

/** The palette's commands in the order they show, grouped as Linear's are. */
const paletteCommands: readonly PaletteCommandEntry[] = [
  fromShortcut("detail", shortcuts.detail, "issues"),
  fromShortcut("status", shortcuts.changeStatus, "issues"),
  fromShortcut("assign", shortcuts.assign, "issues"),
  fromShortcut("comment", shortcuts.comment, "issues"),
  fromShortcut("plan", shortcuts.plan, "issues"),
  fromShortcut("read", shortcuts.markRead, "issues"),
  fromShortcut("snooze", shortcuts.snooze, "issues"),
  fromShortcut("remind", shortcuts.remind, "issues"),
  fromShortcut("open", shortcuts.open, "issues"),
  fromShortcut("copyLink", shortcuts.copyLink, "issues"),
  fromShortcut("refresh", shortcuts.refresh, "issues"),
  fromShortcut("select", shortcuts.select, "issues"),
  fromShortcut("selectGroup", shortcuts.selectGroup, "issues"),
  fromShortcut("clearSelection", shortcuts.clearSelection, "issues"),
  fromShortcut("moveUp", shortcuts.moveUp, "today"),
  fromShortcut("moveDown", shortcuts.moveDown, "today"),
  fromShortcut("carryOver", shortcuts.carryOver, "today"),
  fromShortcut("planDue", shortcuts.planDue, "today"),
  fromShortcut("wrapUp", shortcuts.wrapUp, "today"),
  fromShortcut("filter", shortcuts.filter, "filtered"),
  fromShortcut("search", shortcuts.search, "filtered"),
  {
    value: "clearFilters",
    label: "Clear filters",
    shortcut: undefined,
    group: VIEW_GROUP,
    scope: "filtered",
    focused: false,
  },
  {
    value: "saveView",
    label: "Save View…",
    shortcut: undefined,
    group: VIEW_GROUP,
    scope: "filtered",
    focused: false,
  },
  {
    ...fromShortcut("collapseGroup", shortcuts.collapseGroup, "filtered"),
    focused: true,
  },
  {
    value: "expandGroups",
    label: "Expand all groups",
    shortcut: undefined,
    group: VIEW_GROUP,
    scope: "filtered",
    focused: false,
  },
  fromShortcut("goToMyIssues", shortcuts.goToMyIssues, "always"),
  fromShortcut("goToToday", shortcuts.goToToday, "always"),
  fromShortcut("goToSnoozed", shortcuts.goToSnoozed, "always"),
  fromShortcut("goToNeedsReply", shortcuts.goToNeedsReply, "always"),
  fromShortcut("goToUnassigned", shortcuts.goToUnassigned, "always"),
  fromShortcut("goToSources", shortcuts.goToSources, "always"),
  fromShortcut("goToConnections", shortcuts.goToConnections, "always"),
  fromShortcut("goToMcp", shortcuts.goToMcp, "always"),
  fromShortcut("goToNotifications", shortcuts.goToNotifications, "always"),
  fromShortcut("createIssue", shortcuts.create, "always"),
  fromShortcut("help", shortcuts.help, "always"),
  {
    value: "signOut",
    label: "Sign out",
    shortcut: undefined,
    group: GENERAL_GROUP,
    scope: "always",
    focused: false,
  },
];

/**
 * Display picks in the palette. Their value is `layout:board`,
 * `grouping:priority` or `ordering:updated`. The layouts are commands of
 * their own; grouping and ordering each open a page.
 */
const displayCommands: readonly FilterMenuItem[] = [
  ...Layout.literals.map((layout) => ({
    value: `layout:${layout}`,
    label: `Show as ${layoutLabels[layout]}`,
    group: VIEW_GROUP,
  })),
  { value: `${PAGE_PREFIX}grouping`, label: "Group by…", group: VIEW_GROUP },
  { value: `${PAGE_PREFIX}ordering`, label: "Order by…", group: VIEW_GROUP },
];

/** The "Group by…" and "Order by…" pages, each open on the current pick. */
export const displayPages = (display: Display): readonly PalettePage[] => [
  {
    id: "grouping",
    title: "Group by",
    items: Grouping.literals.map((grouping) => ({
      value: `grouping:${grouping}`,
      label:
        grouping === "none"
          ? "Turn off grouping"
          : `Group by ${groupingLabels[grouping]}`,
      group: VIEW_GROUP,
    })),
    selected: `grouping:${display.grouping}`,
  },
  {
    id: "ordering",
    title: "Order by",
    items: Ordering.literals.map((ordering) => ({
      value: `ordering:${ordering}`,
      label: `Order by ${orderingLabels[ordering]}`,
      group: VIEW_GROUP,
    })),
    selected: `ordering:${display.ordering}`,
  },
];

/** The command that opens the palette's list of every Source. */
const goToSourceCommand: FilterMenuItem = {
  value: `${PAGE_PREFIX}${SOURCES_PAGE}`,
  label: "Go to Source…",
  group: GO_TO_GROUP,
};

const isSourceId = Schema.is(SourceId);

const isLayout = Schema.is(Layout);
const isGrouping = Schema.is(Grouping);
const isOrdering = Schema.is(Ordering);

/** The Display a palette pick asks for, or `null` if it isn't one. */
const displayPick = (value: string, display: Display): Display | null => {
  const [kind, choice] = value.split(":");

  if (kind === "layout" && isLayout(choice)) {
    return { ...display, layout: choice };
  }

  if (kind === "grouping" && isGrouping(choice)) {
    return { ...display, grouping: choice };
  }

  if (kind === "ordering" && isOrdering(choice)) {
    return { ...display, ordering: choice };
  }

  return null;
};

const inScope = (scope: PaletteScope, route: AppRoute) => {
  switch (scope) {
    case "always": {
      return true;
    }

    case "issues": {
      return isIssuesRoute(route);
    }

    case "filtered": {
      return isIssuesRoute(route) && route._tag !== "Today";
    }

    case "today": {
      return route._tag === "Today";
    }

    default: {
      return scope satisfies never;
    }
  }
};

/** On a touch screen the palette is for moving around, so Go to leads. */
const touchGroupOrder: readonly string[] = [GO_TO_GROUP, VIEW_GROUP];

const touchRank = (item: FilterMenuItem) => {
  const rank = touchGroupOrder.indexOf(item.group ?? "");

  return rank === -1 ? touchGroupOrder.length : rank;
};

/**
 * The commands the palette offers on `route`: an Action on an Issue only
 * in an Issues View, and a display or filter pick only where the View has
 * them. Each shows its shortcut, which is how people learn it.
 *
 * On a touch screen no Issue is focused, so the commands that act on one
 * stay out: an Issue's menu and detail panel carry them there. Go to comes
 * first.
 */
export const paletteItems = (
  mod: ModKey,
  route: AppRoute,
  touch = false
): readonly FilterMenuItem[] => {
  const items = paletteCommands.flatMap(
    ({ value, label, shortcut, group, scope, focused }): FilterMenuItem[] => {
      if (!inScope(scope, route) || (touch && focused)) {
        return [];
      }

      const item =
        shortcut === undefined
          ? { value, label, group }
          : { value, label, group, kbd: formatKeys(shortcut.keys, mod) };

      return value === "goToSources" ? [item, goToSourceCommand] : [item];
    }
  );

  // Display picks sit with the View's other commands, before "Go to".
  const goTo = items.findIndex((item) => item.group === GO_TO_GROUP);

  const all = inScope("filtered", route)
    ? [...items.slice(0, goTo), ...displayCommands, ...items.slice(goTo)]
    : items;

  return touch ? all.toSorted((a, b) => touchRank(a) - touchRank(b)) : all;
};

const isIssueRequest = Schema.is(IssueRequest.fields.action);

/** Scrolls the sidebar's list so its current link shows. */
const revealCurrent = (list: HTMLElement) => {
  const link = list.querySelector('[aria-current="page"]');

  if (link === null || list.scrollHeight <= list.clientHeight) {
    return;
  }

  const box = list.getBoundingClientRect();
  const at = link.getBoundingClientRect();

  if (at.top < box.top) {
    list.scrollTop += at.top - box.top;
  } else if (at.bottom > box.bottom) {
    list.scrollTop += at.bottom - box.bottom;
  }
};

/**
 * With many Followed Sources the sidebar's list scrolls. This keeps the
 * current View's link in it, so the list shows where you are. It watches
 * the list, as Followed Sources arrive after the list mounts.
 */
export const RevealCurrentView = Mount.make(
  "RevealCurrentView",
  {},
  (strip: HTMLElement) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const observer = new MutationObserver(() => {
          revealCurrent(strip);
        });

        observer.observe(strip, {
          subtree: true,
          childList: true,
          attributeFilter: ["aria-current"],
        });
        revealCurrent(strip);

        return observer;
      }),
      (observer) =>
        Effect.sync(() => {
          observer.disconnect();
        })
    ).pipe(Effect.andThen(Effect.never), Effect.as(Component.noop))
);

/** A sidebar button that shows its shortcut, which is how people learn it. */
const sidebarButton = <M>(
  h: Html.H<M>,
  options: {
    readonly className: string;
    readonly label: string;
    readonly shortcut: Shortcut;
    readonly mod: ModKey;
    readonly message: M;
  }
) =>
  h.button
    .class(options.className)
    .attr("type", "button")
    .on("click", options.message)
    .children(
      h.span.children(options.label),
      Keycaps(h, options.shortcut.keys, options.mod)
    );

/** Keyboard help: every shortcut, under the palette's groups. */
const helpGroups = shortcutGroups.map((group) => ({
  group,
  shortcuts: Object.values<Shortcut>(shortcuts).filter(
    (shortcut) => shortcut.group === group
  ),
}));

const helpGroupId = (group: ShortcutGroup) =>
  `help-${group.toLowerCase().replaceAll(" ", "-")}`;

/** A link to a View. Hovering it shows its `g` shortcut. */
const viewLink = (
  h: Html.H<typeof ShellMessage.Type>,
  options: {
    readonly href: string;
    readonly label: string;
    readonly current: boolean;
    readonly shortcut: Shortcut;
    /** Whether to show how many Issues in My Issues are unread. */
    readonly unreadCount?: boolean;
  }
) =>
  withHint(
    h.a
      .class("view-link")
      .attrs({
        href: options.href,
        "aria-current": options.current ? "page" : undefined,
      })
      .on("click", ShellMessage.ClickedNavLink()),
    hint(
      `hint-view-${options.label.toLowerCase().replaceAll(" ", "-")}`,
      `Go to ${options.label}`,
      options.shortcut.keys,
      "right"
    ),
    hintEvents
  ).children(
    h.span.children(options.label),
    options.unreadCount === true ? UnreadCount(h, {}) : null
  );

/** My Issues as the User left it, minus a one-off sign-in error. */
const withoutSignInError = (route: MyIssuesRoute): MyIssuesRoute => {
  const { signInError: _shown, ...search } = route.search;

  return { ...route, search };
};

const goToMyIssues = (route: MyIssuesRoute) =>
  AppNavigation.MyIssues.push({ search: route.search }).pipe(Command.asNoop);

const goToUnassigned = AppNavigation.Unassigned.push({}).pipe(Command.asNoop);

const goToSources = AppNavigation.Sources.push({}).pipe(Command.asNoop);

const goToToday = AppNavigation.Today.push({}).pipe(Command.asNoop);

const goToSnoozed = AppNavigation.Snoozed.push({}).pipe(Command.asNoop);

const goToNeedsReply = AppNavigation.NeedsReply.push({}).pipe(Command.asNoop);

/** Opens a Saved View: its built-in View with its Filter and search. */
const goToSavedView = (view: SavedView) => {
  const route = savedViewRoute(view);

  switch (route._tag) {
    case "MyIssues": {
      return AppNavigation.MyIssues.push({ search: route.search }).pipe(
        Command.asNoop
      );
    }

    case "Unassigned": {
      return AppNavigation.Unassigned.push({ search: route.search }).pipe(
        Command.asNoop
      );
    }

    case "Source": {
      return AppNavigation.Source.push({
        params: route.params,
        search: route.search,
      }).pipe(Command.asNoop);
    }

    default: {
      return route satisfies never;
    }
  }
};

const deleteSavedView = (view: SavedView) =>
  DeleteSavedView.make({ params: { id: view.id } }).pipe(
    Command.match({
      onSuccess: () => ShellMessage.DeletedSavedView({ name: view.name }),
      onFailure: () => ShellMessage.FailedDeleteSavedView({ name: view.name }),
    })
  );

const goToMcp = AppNavigation.AccessTokens.push({}).pipe(Command.asNoop);

const goToNotifications = AppNavigation.Notifications.push({}).pipe(
  Command.asNoop
);

const pageCommands: Record<typeof PageCommand.Type, typeof goToMcp> = {
  goToUnassigned,
  goToToday,
  goToSnoozed,
  goToNeedsReply,
  goToSources,
  goToConnections: AppNavigation.Connections.push({}).pipe(Command.asNoop),
  goToMcp,
  goToNotifications,
};

/** How often to check whether the date has changed, so Today rolls over. */
const CLOCK_EVERY = "1 minute";

const isIssuesRoute = Schema.is(IssuesRoute);

/** One Issues View per route, so each starts with its own focus and pages. */
const issuesViewKey = (route: IssuesRouteType) =>
  route._tag === "Source" ? `Source-${route.params.id}` : route._tag;

/** The Issues View a route shows, or `null` for any other page. */
const viewKeyOf = (route: AppRoute) =>
  isIssuesRoute(route) ? issuesViewKey(route) : null;

const signOut = SignOut.make({}).pipe(
  Command.match({
    onSuccess: () => ShellMessage.PressedClose(),
    onFailure: () => ShellMessage.FailedSignOut(),
  })
);

/**
 * Everything a signed-in User sees: the header, the current View, and the
 * keyboard layer over it. Global keys live here so a key does the same
 * thing in every View.
 */
export const Shell = Html.component({
  name: "Shell",
  props: Schema.Struct({
    route: AppRoute,
    user: User,
    mod: ModKey,
    /** The Display this browser saved, which My Issues starts with. */
    display: Display,
    /** Today's date in the browser's timezone when the app opened. */
    today: PlanDate,
  }),
  model: Schema.Struct({
    /** How My Issues lays out its Issues. Saved in the browser on change. */
    display: Display,
    /** My Issues as last seen, so coming back keeps its filters. */
    myIssues: MyIssuesRoute,
    overlay: Overlay,
    notice: Schema.NullOr(Schema.String),
    /** A success to confirm, such as a created Issue. */
    flash: Schema.NullOr(Schema.String),
    /** Where the last Issue was created, so the next one starts there. */
    lastSourceId: Schema.NullOr(Schema.String),
    /** The last palette pick that acts on the focused Issue. */
    request: Schema.NullOr(IssueRequest),
    /** The last Issue picked in the palette's search, for the View to open. */
    reveal: Schema.NullOr(IssueReveal),
    /** Today's date, which names today's Day Plan. Moves at midnight. */
    today: PlanDate,
    /** The sidebar tooltip the pointer rests on. */
    hint: Hover(Hint),
    /** An Issues View's modal menu is open, so the sidebar is inert. */
    viewMenuOpen: Schema.Boolean,
    /** On a narrow screen, the sidebar's drawer is open. */
    navOpen: Schema.Boolean,
    /** A finger is the main pointer, so the palette leaves out focus. */
    touch: Schema.Boolean,
  }),
  message: ShellMessage,
}).make({
  onPropsChange: (props, previous) =>
    props.route === previous.route
      ? undefined
      : ShellMessage.ChangedRoute({
          route: props.route,
          previous: previous.route,
        }),
  init: ($) => ({
    display: $.props.display,
    myIssues:
      $.props.route._tag === "MyIssues"
        ? withoutSignInError($.props.route)
        : AppRoute.MyIssues({}),
    overlay: "none" as const,
    notice: null,
    flash: null,
    lastSourceId: null,
    request: null,
    reveal: null,
    today: $.props.today,
    hint: noHover,
    viewMenuOpen: false,
    navOpen: false,
    touch: false,
  }),
  update: {
    PressedOpenPalette: ($) =>
      $.evolve({ overlay: "palette", flash: null, navOpen: false }),
    PressedCreate: ($) =>
      $.evolve({ overlay: "create", flash: null, navOpen: false }),
    PressedToggleNav: ($) =>
      $.model.navOpen
        ? $.evolve({ navOpen: false }).run(focusNavToggle)
        : $.evolve({ navOpen: true }).run(focusNav),
    PressedCloseNav: ($) =>
      $.model.navOpen
        ? $.evolve({ navOpen: false }).run(focusNavToggle)
        : $.model,
    // Following a link closes the drawer, even to the page already shown.
    ClickedNavLink: ($) =>
      $.model.navOpen ? $.evolve({ navOpen: false }) : $.model,
    ChangedPointer: ($, { touch }) => $.evolve({ touch }),
    // Widened past a phone, the sidebar shows in place.
    ChangedNarrow: ($, { narrow }) =>
      narrow || !$.model.navOpen ? $.model : $.evolve({ navOpen: false }),
    CreatedIssue: ($, { issue, sourceId }) =>
      $.evolve({
        overlay: "none",
        lastSourceId: sourceId,
        flash: `Created ${issue.key}: ${issue.title}`,
      }).run(goToMyIssues($.model.myIssues), restoreFocus),
    PressedOpenHelp: ($) =>
      $.evolve({ overlay: "help", navOpen: false }).run(focusHelp),
    PressedClose: ($) => $.evolve({ overlay: "none" }).run(restoreFocus),
    PressedGoToMyIssues: ($) =>
      $.evolve({ overlay: "none" }).run(goToMyIssues($.model.myIssues)),
    PressedGoToUnassigned: ($) =>
      $.evolve({ overlay: "none" }).run(goToUnassigned),
    PressedGoToToday: ($) => $.evolve({ overlay: "none" }).run(goToToday),
    PressedGoToSnoozed: ($) => $.evolve({ overlay: "none" }).run(goToSnoozed),
    PressedGoToNeedsReply: ($) =>
      $.evolve({ overlay: "none" }).run(goToNeedsReply),
    PressedGoToSources: ($) => $.evolve({ overlay: "none" }).run(goToSources),
    PressedGoToConnections: ($) =>
      $.evolve({ overlay: "none" }).run(
        AppNavigation.Connections.push({}).pipe(Command.asNoop)
      ),
    PressedGoToMcp: ($) => $.evolve({ overlay: "none" }).run(goToMcp),
    PressedGoToNotifications: ($) =>
      $.evolve({ overlay: "none" }).run(goToNotifications),
    ClosedPalette: ($) => $.evolve({ overlay: "none" }).run(restoreFocus),
    PickedPaletteCommand: ($, { value }) => {
      const closed = $.evolve({ overlay: "none" });
      const display = displayPick(value, $.model.display);

      if (display !== null) {
        return closed
          .evolve({ display })
          .run(SaveDisplay.make({ display }), restoreFocus);
      }

      const sourceId = value.startsWith(SOURCE_PREFIX)
        ? value.slice(SOURCE_PREFIX.length)
        : null;

      if (isSourceId(sourceId)) {
        return closed.run(
          AppNavigation.Source.push({
            params: { id: sourceId },
            search: {},
          }).pipe(Command.asNoop)
        );
      }

      if (!isPaletteCommand(value)) {
        return closed;
      }

      if (isIssueRequest(value)) {
        const request = {
          action: value,
          seq: ($.model.request?.seq ?? 0) + 1,
        };

        return isIssuesRoute($.props.route)
          ? closed.evolve({ request })
          : closed;
      }

      if (isPageCommand(value)) {
        return closed.run(pageCommands[value]);
      }

      switch (value) {
        case "createIssue": {
          return $.evolve({ overlay: "create" });
        }

        case "goToMyIssues": {
          return closed.run(goToMyIssues($.model.myIssues));
        }

        case "help": {
          return $.evolve({ overlay: "help" }).run(focusHelp);
        }

        case "signOut": {
          return closed.run(signOut);
        }

        default: {
          return closed;
        }
      }
    },
    // The View opens an Issue it holds in place; any other page goes to
    // the Issue's Source View. Views list open Issues only, so a Done or
    // Canceled one opens in its Provider.
    PickedPaletteIssue: ($, { issue }) => {
      const closed = $.evolve({ overlay: "none" });

      if (!isOpenCategory(issue.status.category)) {
        return Option.match(issue.url, {
          onNone: () =>
            closed
              .evolve({
                flash: `${issue.key} is ${issue.status.name}. It lives only in Padukan, so there’s no other page to open.`,
              })
              .run(restoreFocus),
          onSome: (url) => closed.run(OpenInNewTab.make({ url }), restoreFocus),
        });
      }

      if (isIssuesRoute($.props.route)) {
        return closed
          .evolve({
            reveal: {
              issueId: issue.id,
              sourceId: issue.sourceId,
              seq: ($.model.reveal?.seq ?? 0) + 1,
            },
          })
          .run(restoreFocus);
      }

      return closed.run(
        AppNavigation.Source.push({
          params: { id: issue.sourceId },
          search: { issue: issue.id },
        }).pipe(Command.asNoop)
      );
    },
    PickedSavedView: ($, { view }) =>
      $.evolve({ overlay: "none" }).run(goToSavedView(view)),
    PickedDeleteSavedView: ($, { view }) =>
      $.evolve({ overlay: "none" }).run(deleteSavedView(view), restoreFocus),
    DeletedSavedView: ($, { name }) =>
      $.evolve({ flash: `Deleted the Saved View ${name}.` }),
    FailedDeleteSavedView: ($, { name }) =>
      $.evolve({
        notice: `Couldn’t delete the Saved View ${name}. Check your connection and try again.`,
      }),
    ClickedSignOut: ($) => $.run(signOut),
    MovedFocus: ($) => $.model,
    ChangedDisplay: ($, { display }) =>
      $.evolve({ display }).run(SaveDisplay.make({ display })),
    // A new Issues View starts with its menus closed, so the sidebar is
    // live again; the same View, with new filters, keeps its menu.
    ChangedRoute: ($, { route, previous }) => {
      const next =
        viewKeyOf(route) === viewKeyOf(previous)
          ? { ...$.model, navOpen: false }
          : { ...$.model, viewMenuOpen: false, navOpen: false };

      return route._tag === "MyIssues"
        ? $.set({ ...next, myIssues: withoutSignInError(route) })
        : $.set(next);
    },
    ChangedViewMenu: ($, { open }) => $.evolve({ viewMenuOpen: open }),
    TickedClock: ($, { today }) =>
      today === $.model.today ? $.model : $.evolve({ today }),
    FailedSignOut: ($) =>
      $.evolve({
        notice:
          "Signing out failed. Check your internet connection and try again.",
      }),
    EnteredHint: ($, { hint: item }) =>
      $.evolve({
        hint: (hover) => hoverEntered(hover, item, { instantWhenWarm: true }),
      }),
    LeftHint: ($, { anchor }) =>
      $.evolve({ hint: (hover) => hoverLeft(hover, anchor) }),
    ElapsedHint: ($) => $.evolve({ hint: hoverElapsed }),
    CooledHint: ($) => $.evolve({ hint: hoverCooled }),
    PlacedHint: ($) => $.model,
  },
  // Each page sets its own title; only "Page not found" is drawn here.
  head: ($) =>
    $.props.route._tag === "NotFound" ? [Head.title("Page not found")] : [],
  subscriptions: ({ model }) => [
    HtmlSubscription.onMediaQuery(TOUCH, (touch) =>
      ShellMessage.ChangedPointer({ touch })
    ),
    ...(model.navOpen
      ? [
          HtmlSubscription.onMediaQuery(NARROW, (narrow) =>
            ShellMessage.ChangedNarrow({ narrow })
          ),
        ]
      : []),
    ...hoverSubscriptions("hint", model.hint, {
      delay: HINT_DELAY,
      onElapsed: ShellMessage.ElapsedHint(),
      onCooled: ShellMessage.CooledHint(),
    }),
    Subscription.make(
      "clock",
      Stream.tick(CLOCK_EVERY).pipe(
        Stream.drop(1),
        Stream.mapEffect(() => Effect.sync(() => localPlanDate(new Date()))),
        Stream.map((today) => ShellMessage.TickedClock({ today }))
      )
    ),
    HtmlSubscription.keySequences([
      // The palette opens from anywhere, even from a text field.
      {
        key: "k",
        mod: true,
        message: ShellMessage.PressedOpenPalette(),
        whileTyping: true,
      },
      ...(model.overlay === "none" && model.navOpen
        ? [{ key: "Escape", message: ShellMessage.PressedCloseNav() }]
        : []),
      ...(model.overlay === "none"
        ? [
            { key: "?", shift: true, message: ShellMessage.PressedOpenHelp() },
            { key: "?", message: ShellMessage.PressedOpenHelp() },
            { key: "c", message: ShellMessage.PressedCreate() },
            {
              keys: ["g", "i"] as const,
              message: ShellMessage.PressedGoToMyIssues(),
            },
            {
              keys: ["g", "u"] as const,
              message: ShellMessage.PressedGoToUnassigned(),
            },
            {
              keys: ["g", "t"] as const,
              message: ShellMessage.PressedGoToToday(),
            },
            {
              keys: ["g", "z"] as const,
              message: ShellMessage.PressedGoToSnoozed(),
            },
            {
              keys: ["g", "r"] as const,
              message: ShellMessage.PressedGoToNeedsReply(),
            },
            {
              keys: ["g", "s"] as const,
              message: ShellMessage.PressedGoToSources(),
            },
            {
              keys: ["g", "c"] as const,
              message: ShellMessage.PressedGoToConnections(),
            },
            {
              keys: ["g", "m"] as const,
              message: ShellMessage.PressedGoToMcp(),
            },
            {
              keys: ["g", "n"] as const,
              message: ShellMessage.PressedGoToNotifications(),
            },
          ]
        : [
            {
              key: "Escape",
              message: ShellMessage.PressedClose(),
              whileTyping: true,
            },
          ]),
    ]),
  ],
  view: (h, model) => {
    const blocked = model.overlay !== "none";

    const issuesView = (route: IssuesRouteType) =>
      IssuesView(h, {
        key: issuesViewKey(route),
        props: {
          active: model.overlay === "none",
          mod: h.props.mod,
          request: model.request,
          reveal: model.reveal,
          route,
          display: model.display,
          today: model.today,
        },
        onEmit: {
          ChangedDisplay: ({ display }) =>
            ShellMessage.ChangedDisplay({ display }),
          ChangedMenu: ({ open }) => ShellMessage.ChangedViewMenu({ open }),
        },
      });

    return h.div.class("shell").children(
      // Every page's heading is `#view-title`; the link skips the sidebar.
      h.a
        .class("skip-link")
        .attr("href", "#view-title")
        .onMount(SkipLink())
        .children("Skip to content"),
      // While an overlay or a View's modal menu is open the sidebar is
      // inert, so Tab stays in it and a screen reader reads only it.
      h.header
        .class("sidebar")
        .attrs({
          inert: blocked || model.viewMenuOpen ? "" : undefined,
          "data-nav": model.navOpen ? "open" : undefined,
        })
        .children(
          h.div.class("sidebar-top").children(
            // Only on a narrow screen, where the sidebar is a drawer.
            h.button
              .ref(NavToggle)
              .class("nav-toggle")
              .attrs({
                type: "button",
                "aria-label": "Menu",
                "aria-expanded": model.navOpen ? "true" : "false",
                "aria-controls": "sidebar-drawer",
              })
              .on("click", ShellMessage.PressedToggleNav())
              .children(
                h.span.class("nav-toggle-icon").attr("aria-hidden", "true")
              ),
            h.a
              .class("brand")
              .attr("href", AppRoute.MyIssues.href({}))
              .children("Padukan")
          ),
          h.div.class("sidebar-actions").children(
            sidebarButton(h, {
              className: "sidebar-button sidebar-button-new",
              label: "Create Issue",
              shortcut: shortcuts.create,
              mod: h.props.mod,
              message: ShellMessage.PressedCreate(),
            }),
            sidebarButton(h, {
              className: "sidebar-button sidebar-button-commands",
              label: "Commands",
              shortcut: shortcuts.palette,
              mod: h.props.mod,
              message: ShellMessage.PressedOpenPalette(),
            })
          ),
          // Beside the View on a wide screen; a drawer on a narrow one.
          h.div
            .ref(NavDrawer)
            .class("sidebar-drawer")
            .attrs({ id: "sidebar-drawer", tabindex: "-1" })
            .children(
              // Scrolls on its own once many Sources are followed.
              h.div
                .class("sidebar-nav")
                .onMount(RevealCurrentView())
                .children(
                  h.nav
                    .class("views")
                    .attr("aria-label", "Views")
                    .children(
                      viewLink(h, {
                        href: AppRoute.print(model.myIssues),
                        label: "My Issues",
                        current: h.props.route._tag === "MyIssues",
                        shortcut: shortcuts.goToMyIssues,
                        unreadCount: true,
                      }),
                      viewLink(h, {
                        href: AppRoute.Today.href({}),
                        label: "Today",
                        current: h.props.route._tag === "Today",
                        shortcut: shortcuts.goToToday,
                      }),
                      viewLink(h, {
                        href: AppRoute.NeedsReply.href({}),
                        label: "Needs reply",
                        current: h.props.route._tag === "NeedsReply",
                        shortcut: shortcuts.goToNeedsReply,
                      }),
                      viewLink(h, {
                        href: AppRoute.Unassigned.href({}),
                        label: "Unassigned",
                        current: h.props.route._tag === "Unassigned",
                        shortcut: shortcuts.goToUnassigned,
                      }),
                      viewLink(h, {
                        href: AppRoute.Snoozed.href({}),
                        label: "Snoozed",
                        current: h.props.route._tag === "Snoozed",
                        shortcut: shortcuts.goToSnoozed,
                      })
                    ),
                  SavedViewsNav(h, {
                    props: {
                      current: isIssuesRoute(h.props.route)
                        ? h.props.route
                        : null,
                    },
                    onEmit: { Picked: () => ShellMessage.ClickedNavLink() },
                  }),
                  FollowedSourcesNav(h, {
                    props: {
                      current:
                        h.props.route._tag === "Source"
                          ? h.props.route.params.id
                          : null,
                    },
                    onEmit: { Picked: () => ShellMessage.ClickedNavLink() },
                  }),
                  // The pages that set Padukan up, apart from the Issue Views.
                  h.nav
                    .class("views sidebar-settings")
                    .attr("aria-label", "Settings")
                    .children(
                      viewLink(h, {
                        href: AppRoute.Sources.href({}),
                        label: "Sources",
                        current: h.props.route._tag === "Sources",
                        shortcut: shortcuts.goToSources,
                      }),
                      viewLink(h, {
                        href: AppRoute.Connections.href({}),
                        label: "Connections",
                        current:
                          h.props.route._tag === "Connections" ||
                          h.props.route._tag === "Connection",
                        shortcut: shortcuts.goToConnections,
                      }),
                      viewLink(h, {
                        href: AppRoute.AccessTokens.href({}),
                        label: "MCP",
                        current: h.props.route._tag === "AccessTokens",
                        shortcut: shortcuts.goToMcp,
                      }),
                      viewLink(h, {
                        href: AppRoute.Notifications.href({}),
                        label: "Notifications",
                        current: h.props.route._tag === "Notifications",
                        shortcut: shortcuts.goToNotifications,
                      })
                    )
                ),
              h.div.class("sidebar-footer").children(
                SyncDriver(h, {}),
                sidebarButton(h, {
                  className: "sidebar-button sidebar-button-shortcuts",
                  label: shortcuts.help.label,
                  shortcut: shortcuts.help,
                  mod: h.props.mod,
                  message: ShellMessage.PressedOpenHelp(),
                }),
                h.div.class("account").children(
                  h.span
                    .class("user")
                    .attr("title", h.props.user.name)
                    .children(h.props.user.name),
                  h.button
                    .class("link-button")
                    .attr("type", "button")
                    .on("click", ShellMessage.ClickedSignOut())
                    .children(
                      h.isRunning(SignOut) ? "Signing out…" : "Sign out"
                    )
                )
              )
            ),
          // Inside the header, which stacks on its own, so the drawer is
          // above it. Last, so opening it doesn't move the drawer.
          model.navOpen
            ? h.div
                .class("sidebar-scrim")
                .attr("aria-hidden", "true")
                .on("click", ShellMessage.PressedCloseNav())
            : null
        ),
      h.div
        .class("content")
        .attr("inert", blocked || model.navOpen ? "" : undefined)
        .children(
          // Both live regions stay mounted, so a screen reader hears each
          // message that appears in them.
          h.div
            .attr("role", "alert")
            .children(
              model.notice === null
                ? null
                : h.div
                    .class("shell-messages")
                    .children(h.p.class("alert").children(model.notice))
            ),
          h.div
            .attr("role", "status")
            .children(
              model.flash === null
                ? null
                : h.div
                    .class("shell-messages")
                    .children(h.p.class("notice").children(model.flash))
            ),
          AppRoute.match(h.props.route, {
            MyIssues: (route) => issuesView(route),
            Unassigned: (route) => issuesView(route),
            Source: (route) => issuesView(route),
            Today: (route) => issuesView(route),
            Snoozed: (route) => issuesView(route),
            NeedsReply: (route) => issuesView(route),
            Sources: () =>
              SourcesPage(h, {
                props: {
                  active: model.overlay === "none",
                  mod: h.props.mod,
                },
              }),
            Connections: ({ search }) =>
              ConnectionsPage(h, {
                props: {
                  connected: search.connected ?? null,
                  connectError: search.connectError ?? null,
                },
              }),
            Connection: ({ params }) =>
              ConnectionPage(h, {
                key: params.id,
                props: { id: params.id },
              }),
            AccessTokens: () => AccessTokensPage(h, { props: {} }),
            Notifications: () => NotificationsPage(h, { props: {} }),
            NotFound: () =>
              h.main
                .class("view")
                .children(
                  h.div
                    .class("empty")
                    .children(
                      h.h1
                        .class("empty-title")
                        .attr("id", "view-title")
                        .children("Page not found"),
                      h.p
                        .class("muted")
                        .children("This address doesn’t match any View."),
                      h.a
                        .class("button")
                        .attr("href", AppRoute.MyIssues.href({}))
                        .children("Go to My Issues")
                    )
                ),
          })
        ),
      model.overlay === "palette"
        ? Backdrop(
            h,
            ShellMessage.ClosedPalette(),
            CommandPalette(h, {
              key: "palette",
              props: {
                commands: paletteItems(h.props.mod, h.props.route, model.touch),
                pages: displayPages(model.display),
              },
              onEmit: {
                Picked: ({ value }) =>
                  ShellMessage.PickedPaletteCommand({ value }),
                PickedIssue: ({ issue }) =>
                  ShellMessage.PickedPaletteIssue({ issue }),
                PickedSavedView: ({ view }) =>
                  ShellMessage.PickedSavedView({ view }),
                PickedDeleteSavedView: ({ view }) =>
                  ShellMessage.PickedDeleteSavedView({ view }),
                Closed: () => ShellMessage.ClosedPalette(),
              },
            })
          )
        : null,
      model.overlay === "create"
        ? Backdrop(
            h,
            undefined,
            CreateIssueDialog(h, {
              key: "create",
              props: { lastSourceId: model.lastSourceId, mod: h.props.mod },
              onEmit: {
                Created: ({ issue, sourceId }) =>
                  ShellMessage.CreatedIssue({ issue, sourceId }),
                Closed: () => ShellMessage.PressedClose(),
              },
            })
          )
        : null,
      model.overlay === "help"
        ? Backdrop(
            h,
            ShellMessage.PressedClose(),
            h.section
              .ref(HelpDialog)
              .class("help")
              .attrs({
                role: "dialog",
                "aria-modal": "true",
                "aria-label": "Keyboard shortcuts",
                tabindex: "-1",
              })
              .children(
                h.header
                  .class("help-header")
                  .children(
                    h.h2.children("Keyboard shortcuts"),
                    h.button
                      .class("button button-quiet")
                      .attr("type", "button")
                      .on("click", ShellMessage.PressedClose())
                      .children("Close", h.kbd.children("Esc"))
                  ),
                helpGroups.map(({ group, shortcuts: own }) =>
                  h.section
                    .key(group)
                    .class("help-group")
                    .attr("aria-labelledby", helpGroupId(group))
                    .children(
                      h.h3
                        .class("help-group-title")
                        .attr("id", helpGroupId(group))
                        .children(group),
                      h.ul
                        .class("help-list")
                        .children(
                          own.map((shortcut) =>
                            h.li
                              .key(shortcut.label)
                              .children(
                                h.span.children(
                                  shortcut.label,
                                  shortcut.where === undefined
                                    ? null
                                    : h.span
                                        .class("help-where")
                                        .children(shortcut.where)
                                ),
                                h.span
                                  .class("help-keys")
                                  .children(
                                    Keycaps(h, shortcut.keys, h.props.mod)
                                  )
                              )
                          )
                        )
                    )
                )
              )
          )
        : null,
      blocked
        ? null
        : HintPopup(
            h,
            model.hint.shown,
            h.props.mod,
            ShellMessage.PlacedHint(),
            model.hint.warm
          )
    );
  },
});
