import { Issue, PlanDate, User } from "@padukan/domain";
import { Effect, Schema, Stream } from "effect";
import {
  Command,
  Component,
  Mount,
  Router,
  Subscription,
  UiSchema,
} from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";

import { SignOut } from "#api/sign-out";
import { AccessTokensPage } from "#components/access-tokens-page";
import { ConnectionPage } from "#components/connection-page";
import { ConnectionsPage } from "#components/connections-page";
import { CreateIssueDialog } from "#components/create-issue-dialog";
import { FollowedSourcesNav } from "#components/followed-sources-nav";
import { IssueRequest, IssuesView } from "#components/issues-view";
import { SourcesPage } from "#components/sources-page";
import { SyncDriver } from "#components/sync-driver";
import { RestoreFocus, SaveDisplay } from "#domain/browser";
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
import { formatKeys, ModKey, shortcuts } from "#domain/shortcut";
import type { Shortcut } from "#domain/shortcut";
import { Backdrop } from "#kit/backdrop";
import { FilterMenu } from "#kit/filter-menu";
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
  PressedClose: {},
  PressedGoToMyIssues: {},
  PressedGoToUnassigned: {},
  PressedGoToToday: {},
  PressedGoToSources: {},
  PressedGoToConnections: {},
  PressedGoToMcp: {},
  PressedCreate: {},
  CreatedIssue: { issue: Issue, sourceId: Schema.String },
  PickedPaletteCommand: { value: Schema.String },
  ClosedPalette: {},
  ClickedSignOut: {},
  FailedSignOut: {},
  MovedFocus: {},
  ChangedDisplay: { display: Display },
  VisitedMyIssues: { route: MyIssuesRoute },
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
  "plan",
  "moveUp",
  "moveDown",
  "carryOver",
  "filter",
  "search",
  "clearFilters",
  "collapseGroup",
  "expandGroups",
  "goToMyIssues",
  "goToUnassigned",
  "goToToday",
  "goToSources",
  "goToConnections",
  "goToMcp",
  "help",
  "signOut",
]);

type PaletteCommand = typeof PaletteCommand.Type;

const isPaletteCommand = Schema.is(PaletteCommand);

const paletteCommands: readonly {
  readonly value: PaletteCommand;
  readonly label: string;
  readonly shortcut: Shortcut | undefined;
}[] = [
  {
    value: "createIssue",
    label: shortcuts.create.label,
    shortcut: shortcuts.create,
  },
  {
    value: "select",
    label: shortcuts.select.label,
    shortcut: shortcuts.select,
  },
  {
    value: "selectGroup",
    label: shortcuts.selectGroup.label,
    shortcut: shortcuts.selectGroup,
  },
  {
    value: "clearSelection",
    label: shortcuts.clearSelection.label,
    shortcut: shortcuts.clearSelection,
  },
  {
    value: "status",
    label: shortcuts.changeStatus.label,
    shortcut: shortcuts.changeStatus,
  },
  {
    value: "assign",
    label: shortcuts.assign.label,
    shortcut: shortcuts.assign,
  },
  {
    value: "comment",
    label: shortcuts.comment.label,
    shortcut: shortcuts.comment,
  },
  {
    value: "detail",
    label: shortcuts.detail.label,
    shortcut: shortcuts.detail,
  },
  { value: "open", label: shortcuts.open.label, shortcut: shortcuts.open },
  {
    value: "copyLink",
    label: shortcuts.copyLink.label,
    shortcut: shortcuts.copyLink,
  },
  {
    value: "refresh",
    label: shortcuts.refresh.label,
    shortcut: shortcuts.refresh,
  },
  { value: "plan", label: shortcuts.plan.label, shortcut: shortcuts.plan },
  {
    value: "moveUp",
    label: shortcuts.moveUp.label,
    shortcut: shortcuts.moveUp,
  },
  {
    value: "moveDown",
    label: shortcuts.moveDown.label,
    shortcut: shortcuts.moveDown,
  },
  {
    value: "carryOver",
    label: shortcuts.carryOver.label,
    shortcut: shortcuts.carryOver,
  },
  {
    value: "filter",
    label: shortcuts.filter.label,
    shortcut: shortcuts.filter,
  },
  {
    value: "search",
    label: shortcuts.search.label,
    shortcut: shortcuts.search,
  },
  { value: "clearFilters", label: "Clear filters", shortcut: undefined },
  {
    value: "collapseGroup",
    label: shortcuts.collapseGroup.label,
    shortcut: shortcuts.collapseGroup,
  },
  { value: "expandGroups", label: "Expand all groups", shortcut: undefined },
  {
    value: "goToMyIssues",
    label: shortcuts.goToMyIssues.label,
    shortcut: shortcuts.goToMyIssues,
  },
  {
    value: "goToUnassigned",
    label: shortcuts.goToUnassigned.label,
    shortcut: shortcuts.goToUnassigned,
  },
  {
    value: "goToToday",
    label: shortcuts.goToToday.label,
    shortcut: shortcuts.goToToday,
  },
  {
    value: "goToSources",
    label: shortcuts.goToSources.label,
    shortcut: shortcuts.goToSources,
  },
  {
    value: "goToConnections",
    label: shortcuts.goToConnections.label,
    shortcut: shortcuts.goToConnections,
  },
  {
    value: "goToMcp",
    label: shortcuts.goToMcp.label,
    shortcut: shortcuts.goToMcp,
  },
  { value: "help", label: shortcuts.help.label, shortcut: shortcuts.help },
  { value: "signOut", label: "Sign out", shortcut: undefined },
];

/**
 * Display picks in the palette, such as "Group by Priority". Their value
 * is `layout:board`, `grouping:priority` or `ordering:updated`.
 */
const displayCommands: readonly FilterMenuItem[] = [
  ...Layout.literals.map((layout) => ({
    value: `layout:${layout}`,
    label: `Show as ${layoutLabels[layout]}`,
  })),
  ...Grouping.literals.map((grouping) => ({
    value: `grouping:${grouping}`,
    label:
      grouping === "none"
        ? "Turn off grouping"
        : `Group by ${groupingLabels[grouping]}`,
  })),
  ...Ordering.literals.map((ordering) => ({
    value: `ordering:${ordering}`,
    label: `Order by ${orderingLabels[ordering]}`,
  })),
];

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

const paletteItems = (mod: ModKey): readonly FilterMenuItem[] => [
  ...paletteCommands.map(({ value, label, shortcut }) =>
    shortcut === undefined
      ? { value, label }
      : { value, label, kbd: formatKeys(shortcut.keys, mod) }
  ),
  ...displayCommands,
];

const isIssueRequest = Schema.is(IssueRequest.fields.action);

/** Scrolls the strip so its current link shows, clear of the end fade. */
const revealCurrent = (strip: HTMLElement) => {
  const link = strip.querySelector('[aria-current="page"]');

  if (link === null || strip.scrollWidth <= strip.clientWidth) {
    return;
  }

  const box = strip.getBoundingClientRect();
  const at = link.getBoundingClientRect();

  if (at.left < box.left) {
    strip.scrollLeft += at.left - box.left;
  } else if (at.right > box.right) {
    strip.scrollLeft += at.right - box.right + 24;
  }
};

/**
 * On a narrow screen the Views scroll sideways in one strip. This keeps the
 * current View's link in it, so the strip shows where you are. It watches
 * the strip, as Followed Sources arrive after the strip mounts.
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

/** A link to a View. Hovering it shows its `g` shortcut. */
const viewLink = (
  h: Html.H<typeof ShellMessage.Type>,
  options: {
    readonly href: string;
    readonly label: string;
    readonly current: boolean;
    readonly shortcut: Shortcut;
  }
) =>
  withHint(
    h.a.class("view-link").attrs({
      href: options.href,
      "aria-current": options.current ? "page" : undefined,
    }),
    hint(
      `hint-view-${options.label.toLowerCase().replaceAll(" ", "-")}`,
      `Go to ${options.label}`,
      options.shortcut.keys,
      "right"
    ),
    hintEvents
  ).children(h.span.children(options.label));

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

const goToMcp = AppNavigation.AccessTokens.push({}).pipe(Command.asNoop);

/** How often to check whether the date has changed, so Today rolls over. */
const CLOCK_EVERY = "1 minute";

const isIssuesRoute = Schema.is(IssuesRoute);

/** One Issues View per route, so each starts with its own focus and pages. */
const issuesViewKey = (route: IssuesRouteType) =>
  route._tag === "Source" ? `Source-${route.params.id}` : route._tag;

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
    /** Today's date, which names today's Day Plan. Moves at midnight. */
    today: PlanDate,
    /** The sidebar tooltip the pointer rests on. */
    hint: Hover(Hint),
  }),
  message: ShellMessage,
}).make({
  onPropsChange: (props, previous) =>
    props.route._tag === "MyIssues" && props.route !== previous.route
      ? ShellMessage.VisitedMyIssues({ route: props.route })
      : undefined,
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
    today: $.props.today,
    hint: noHover,
  }),
  update: {
    PressedOpenPalette: ($) => $.evolve({ overlay: "palette", flash: null }),
    PressedCreate: ($) => $.evolve({ overlay: "create", flash: null }),
    CreatedIssue: ($, { issue, sourceId }) =>
      $.evolve({
        overlay: "none",
        lastSourceId: sourceId,
        flash: `Created ${issue.key}: ${issue.title}`,
      }).run(goToMyIssues($.model.myIssues), restoreFocus),
    PressedOpenHelp: ($) => $.evolve({ overlay: "help" }).run(focusHelp),
    PressedClose: ($) => $.evolve({ overlay: "none" }).run(restoreFocus),
    PressedGoToMyIssues: ($) =>
      $.evolve({ overlay: "none" }).run(goToMyIssues($.model.myIssues)),
    PressedGoToUnassigned: ($) =>
      $.evolve({ overlay: "none" }).run(goToUnassigned),
    PressedGoToToday: ($) => $.evolve({ overlay: "none" }).run(goToToday),
    PressedGoToSources: ($) => $.evolve({ overlay: "none" }).run(goToSources),
    PressedGoToConnections: ($) =>
      $.evolve({ overlay: "none" }).run(
        AppNavigation.Connections.push({}).pipe(Command.asNoop)
      ),
    PressedGoToMcp: ($) => $.evolve({ overlay: "none" }).run(goToMcp),
    ClosedPalette: ($) => $.evolve({ overlay: "none" }).run(restoreFocus),
    PickedPaletteCommand: ($, { value }) => {
      const closed = $.evolve({ overlay: "none" });
      const display = displayPick(value, $.model.display);

      if (display !== null) {
        return closed
          .evolve({ display })
          .run(SaveDisplay.make({ display }), restoreFocus);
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

      switch (value) {
        case "createIssue": {
          return $.evolve({ overlay: "create" });
        }

        case "goToMyIssues": {
          return closed.run(goToMyIssues($.model.myIssues));
        }

        case "goToUnassigned": {
          return closed.run(goToUnassigned);
        }

        case "goToToday": {
          return closed.run(goToToday);
        }

        case "goToSources": {
          return closed.run(goToSources);
        }

        case "goToConnections": {
          return closed.run(
            AppNavigation.Connections.push({}).pipe(Command.asNoop)
          );
        }

        case "goToMcp": {
          return closed.run(goToMcp);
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
    ClickedSignOut: ($) => $.run(signOut),
    MovedFocus: ($) => $.model,
    ChangedDisplay: ($, { display }) =>
      $.evolve({ display }).run(SaveDisplay.make({ display })),
    VisitedMyIssues: ($, { route }) =>
      $.evolve({ myIssues: withoutSignInError(route) }),
    TickedClock: ($, { today }) =>
      today === $.model.today ? $.model : $.evolve({ today }),
    FailedSignOut: ($) =>
      $.evolve({
        notice: "Signing out failed. Check your connection and try again.",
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
  subscriptions: ({ model }) => [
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
          route,
          display: model.display,
          today: model.today,
        },
        onEmit: {
          ChangedDisplay: ({ display }) =>
            ShellMessage.ChangedDisplay({ display }),
        },
      });

    return h.div.class("shell").children(
      // While an overlay is open the page behind it is inert, so Tab
      // stays in the overlay and a screen reader reads only the overlay.
      h.header
        .class("sidebar")
        .attr("inert", blocked ? "" : undefined)
        .children(
          h.a
            .class("brand")
            .attr("href", AppRoute.MyIssues.href({}))
            .children("Padukan"),
          h.div.class("sidebar-actions").children(
            sidebarButton(h, {
              className: "sidebar-button sidebar-button-new",
              label: "New Issue",
              shortcut: shortcuts.create,
              mod: h.props.mod,
              message: ShellMessage.PressedCreate(),
            }),
            sidebarButton(h, {
              className: "sidebar-button",
              label: "Commands",
              shortcut: shortcuts.palette,
              mod: h.props.mod,
              message: ShellMessage.PressedOpenPalette(),
            })
          ),
          // One strip that scrolls sideways on a narrow screen.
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
                  }),
                  viewLink(h, {
                    href: AppRoute.Today.href({}),
                    label: "Today",
                    current: h.props.route._tag === "Today",
                    shortcut: shortcuts.goToToday,
                  }),
                  viewLink(h, {
                    href: AppRoute.Unassigned.href({}),
                    label: "Unassigned",
                    current: h.props.route._tag === "Unassigned",
                    shortcut: shortcuts.goToUnassigned,
                  }),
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
                  })
                ),
              FollowedSourcesNav(h, {
                props: {
                  current:
                    h.props.route._tag === "Source"
                      ? h.props.route.params.id
                      : null,
                },
              })
            ),
          h.div.class("sidebar-footer").children(
            SyncDriver(h, {}),
            sidebarButton(h, {
              className: "sidebar-button sidebar-button-shortcuts",
              label: "Shortcuts",
              shortcut: shortcuts.help,
              mod: h.props.mod,
              message: ShellMessage.PressedOpenHelp(),
            }),
            h.div.class("account").children(
              h.span.class("user").children(h.props.user.name),
              h.button
                .class("link-button")
                .attr("type", "button")
                .on("click", ShellMessage.ClickedSignOut())
                .children(h.isRunning(SignOut) ? "Signing out…" : "Sign out")
            )
          )
        ),
      h.div
        .class("content")
        .attr("inert", blocked ? "" : undefined)
        .children(
          model.notice === null && model.flash === null
            ? null
            : h.div
                .class("shell-messages")
                .children(
                  model.notice === null
                    ? null
                    : h.p
                        .class("alert")
                        .attr("role", "alert")
                        .children(model.notice),
                  model.flash === null
                    ? null
                    : h.p
                        .class("notice")
                        .attr("role", "status")
                        .children(model.flash)
                ),
          AppRoute.match(h.props.route, {
            MyIssues: (route) => issuesView(route),
            Unassigned: (route) => issuesView(route),
            Source: (route) => issuesView(route),
            Today: (route) => issuesView(route),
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
            NotFound: () =>
              h.main
                .class("view")
                .children(
                  h.div
                    .class("empty")
                    .children(
                      h.h1.class("empty-title").children("Page not found"),
                      h.p
                        .class("muted")
                        .children("This address doesn't match any View."),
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
            FilterMenu(h, {
              key: "palette",
              props: {
                label: "Command palette",
                placeholder: "Type a command…",
                items: paletteItems(h.props.mod),
                selected: null,
                emptyText: "No command matches.",
              },
              onEmit: {
                Picked: ({ value }) =>
                  ShellMessage.PickedPaletteCommand({ value }),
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
                h.ul
                  .class("help-list")
                  .children(
                    Object.values(shortcuts).map((shortcut) =>
                      h.li
                        .key(shortcut.label)
                        .children(
                          h.span.children(shortcut.label),
                          h.span
                            .class("help-keys")
                            .children(Keycaps(h, shortcut.keys, h.props.mod))
                        )
                    )
                  )
              )
          )
        : null,
      blocked
        ? null
        : HintPopup(h, model.hint.shown, h.props.mod, ShellMessage.PlacedHint())
    );
  },
});
