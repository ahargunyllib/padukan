import { Issue, User } from "@padukan/domain";
import { Schema } from "effect";
import { Command, Router, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";

import { SignOut } from "#api/sign-out";
import { ConnectionsPage } from "#components/connections-page";
import { CreateIssueDialog } from "#components/create-issue-dialog";
import { IssueAction, IssueRequest, MyIssues } from "#components/my-issues";
import { SyncDriver } from "#components/sync-driver";
import { formatKeys, ModKey, shortcuts } from "#domain/shortcut";
import type { Shortcut } from "#domain/shortcut";
import { FilterMenu } from "#kit/filter-menu";
import type { FilterMenuItem } from "#kit/filter-menu";
import { AppRoute } from "#routes";

const Overlay = Schema.Literals(["none", "palette", "help", "create"]);

const AppNavigation = Router.navigable(AppRoute);

export const ShellMessage = UiSchema.TaggedEnum({
  PressedOpenPalette: {},
  PressedOpenHelp: {},
  PressedClose: {},
  PressedGoToMyIssues: {},
  PressedGoToConnections: {},
  PressedCreate: {},
  CreatedIssue: { issue: Issue, sourceId: Schema.String },
  PickedPaletteCommand: { value: Schema.String },
  ClosedPalette: {},
  ClickedSignOut: {},
  FailedSignOut: {},
});

const PaletteCommand = Schema.Literals([
  "createIssue",
  "detail",
  "status",
  "comment",
  "open",
  "goToMyIssues",
  "goToConnections",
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
    value: "status",
    label: shortcuts.changeStatus.label,
    shortcut: shortcuts.changeStatus,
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
    value: "goToMyIssues",
    label: shortcuts.goToMyIssues.label,
    shortcut: shortcuts.goToMyIssues,
  },
  {
    value: "goToConnections",
    label: shortcuts.goToConnections.label,
    shortcut: shortcuts.goToConnections,
  },
  { value: "help", label: shortcuts.help.label, shortcut: shortcuts.help },
  { value: "signOut", label: "Sign out", shortcut: undefined },
];

const paletteItems = (mod: typeof ModKey.Type): readonly FilterMenuItem[] =>
  paletteCommands.map(({ value, label, shortcut }) =>
    shortcut === undefined
      ? { value, label }
      : { value, label, hint: formatKeys(shortcut.keys, mod) }
  );

const isIssueAction = Schema.is(IssueAction);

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
  props: Schema.Struct({ route: AppRoute, user: User, mod: ModKey }),
  model: Schema.Struct({
    overlay: Overlay,
    notice: Schema.NullOr(Schema.String),
    /** A success to confirm, such as a created Issue. */
    flash: Schema.NullOr(Schema.String),
    /** Where the last Issue was created, so the next one starts there. */
    lastSourceId: Schema.NullOr(Schema.String),
    /** The last palette pick that acts on the focused Issue. */
    request: Schema.NullOr(IssueRequest),
  }),
  message: ShellMessage,
}).make({
  init: () => ({
    overlay: "none" as const,
    notice: null,
    flash: null,
    lastSourceId: null,
    request: null,
  }),
  update: {
    PressedOpenPalette: ($) => $.evolve({ overlay: "palette", flash: null }),
    PressedCreate: ($) => $.evolve({ overlay: "create", flash: null }),
    CreatedIssue: ($, { issue, sourceId }) =>
      $.evolve({
        overlay: "none",
        lastSourceId: sourceId,
        flash: `Created ${issue.key}: ${issue.title}`,
      }).run(AppNavigation.MyIssues.push({}).pipe(Command.asNoop)),
    PressedOpenHelp: ($) => $.evolve({ overlay: "help" }),
    PressedClose: ($) => $.evolve({ overlay: "none" }),
    PressedGoToMyIssues: ($) =>
      $.evolve({ overlay: "none" }).run(
        AppNavigation.MyIssues.push({}).pipe(Command.asNoop)
      ),
    PressedGoToConnections: ($) =>
      $.evolve({ overlay: "none" }).run(
        AppNavigation.Connections.push({}).pipe(Command.asNoop)
      ),
    ClosedPalette: ($) => $.evolve({ overlay: "none" }),
    PickedPaletteCommand: ($, { value }) => {
      const closed = $.evolve({ overlay: "none" });

      if (!isPaletteCommand(value)) {
        return closed;
      }

      if (isIssueAction(value)) {
        const request = {
          action: value,
          seq: ($.model.request?.seq ?? 0) + 1,
        };

        return $.props.route._tag === "MyIssues"
          ? closed.evolve({ request })
          : closed;
      }

      switch (value) {
        case "createIssue": {
          return $.evolve({ overlay: "create" });
        }

        case "goToMyIssues": {
          return closed.run(
            AppNavigation.MyIssues.push({}).pipe(Command.asNoop)
          );
        }

        case "goToConnections": {
          return closed.run(
            AppNavigation.Connections.push({}).pipe(Command.asNoop)
          );
        }

        case "help": {
          return $.evolve({ overlay: "help" });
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
    FailedSignOut: ($) =>
      $.evolve({
        notice: "Signing out failed. Check your connection and try again.",
      }),
  },
  subscriptions: ({ model }) => [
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
              keys: ["g", "c"] as const,
              message: ShellMessage.PressedGoToConnections(),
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
  view: (h, model) =>
    h.div.class("shell").children(
      h.header.class("topbar").children(
        h.a
          .class("brand")
          .attr("href", AppRoute.MyIssues.href({}))
          .children("Padukan"),
        h.nav
          .class("views")
          .attr("aria-label", "Views")
          .children(
            h.a
              .class("view-link")
              .attrs({
                href: AppRoute.MyIssues.href({}),
                "aria-current":
                  h.props.route._tag === "MyIssues" ? "page" : undefined,
              })
              .children("My Issues"),
            h.a
              .class("view-link")
              .attrs({
                href: AppRoute.Connections.href({}),
                "aria-current":
                  h.props.route._tag === "Connections" ? "page" : undefined,
              })
              .children("Connections")
          ),
        h.button
          .class("palette-button")
          .attr("type", "button")
          .on("click", ShellMessage.PressedOpenPalette())
          .children(
            "Commands",
            h.kbd.children(formatKeys(shortcuts.palette.keys, h.props.mod))
          ),
        SyncDriver(h, {}),
        h.span.class("user").children(h.props.user.name),
        h.button
          .class("link-button")
          .attr("type", "button")
          .on("click", ShellMessage.ClickedSignOut())
          .children(h.isRunning(SignOut) ? "Signing out…" : "Sign out")
      ),
      model.notice === null
        ? null
        : h.p.class("alert").attr("role", "alert").children(model.notice),
      model.flash === null
        ? null
        : h.p.class("notice").attr("role", "status").children(model.flash),
      AppRoute.match(h.props.route, {
        MyIssues: () =>
          MyIssues(h, {
            props: {
              active: model.overlay === "none",
              mod: h.props.mod,
              request: model.request,
            },
          }),
        Connections: ({ search }) =>
          ConnectionsPage(h, {
            props: {
              connected: search.connected ?? null,
              connectError: search.connectError ?? null,
            },
          }),
        NotFound: () =>
          h.main
            .class("view")
            .children(
              h.h1.class("view-title").children("Page not found"),
              h.p.children(
                h.a
                  .attr("href", AppRoute.MyIssues.href({}))
                  .children("Go to My Issues")
              )
            ),
      }),
      model.overlay === "palette"
        ? h.div.class("overlay").children(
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
        ? h.div.class("overlay").children(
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
        ? h.div.class("overlay").children(
            h.section
              .class("help")
              .attrs({ role: "dialog", "aria-label": "Keyboard shortcuts" })
              .children(
                h.h2.children("Keyboard shortcuts"),
                h.dl
                  .class("help-list")
                  .children(
                    Object.values(shortcuts).map((shortcut) =>
                      h.div
                        .key(shortcut.label)
                        .children(
                          h.dt.children(
                            h.kbd.children(
                              formatKeys(shortcut.keys, h.props.mod)
                            )
                          ),
                          h.dd.children(shortcut.label)
                        )
                    )
                  ),
                h.p.class("muted").children("Press Esc to close.")
              )
          )
        : null
    ),
});
