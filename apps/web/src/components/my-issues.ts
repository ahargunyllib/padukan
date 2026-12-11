import type { Connection, Issue, StatusCategory } from "@padukan/domain";
import { IssueId, Status } from "@padukan/domain";
import { Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";

import { ListConnections } from "#api/queries/list-connections";
import { ListMyIssues } from "#api/queries/list-my-issues";
import { SetStatus } from "#api/set-status";
import { IssuePanel } from "#components/issue-panel";
import { StatusMenu } from "#components/status-menu";
import { OpenInNewTab } from "#domain/browser";
import { providerNames } from "#domain/provider";
import { ModKey, shortcuts } from "#domain/shortcut";
import { isOpenCategory } from "#domain/status";
import { Backdrop } from "#kit/backdrop";
import { Keycaps } from "#kit/keycaps";
import { AppRoute } from "#routes";

/** Most actionable first. Done and Canceled are not "open". */
export const openCategories = [
  { category: "in_progress", label: "In Progress" },
  { category: "todo", label: "Todo" },
  { category: "backlog", label: "Backlog" },
] as const satisfies readonly {
  readonly category: StatusCategory;
  readonly label: string;
}[];

export interface IssueGroup {
  readonly category: StatusCategory;
  readonly label: string;
  readonly issues: readonly Issue[];
}

/**
 * Groups by Status Category, then by Connection in the order the User
 * connected them. Within a Connection, by the Provider's Status order.
 */
export const groupIssues = (
  issues: readonly Issue[],
  connections: readonly Connection[]
): readonly IssueGroup[] => {
  const order = new Map(connections.map((c, index) => [c.id, index]));
  const rank = (issue: Issue) => order.get(issue.connectionId) ?? order.size;

  return openCategories.flatMap(({ category, label }) => {
    const inCategory = issues
      .filter((issue) => issue.status.category === category)
      .toSorted(
        (x, y) => rank(x) - rank(y) || x.status.position - y.status.position
      );

    return inCategory.length === 0
      ? []
      : [{ category, label, issues: inCategory }];
  });
};

const FocusedRow = Html.ref("FocusedRow", "li");

/** An Action on the focused Issue, from a key or from the command palette. */
export const IssueAction = Schema.Literals([
  "detail",
  "status",
  "comment",
  "open",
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

export const MyIssuesMessage = UiSchema.TaggedEnum({
  PressedNext: {},
  PressedPrevious: {},
  PressedEscape: {},
  Requested: { action: IssueAction },
  ClickedRow: { id: IssueId },
  ScrolledToFocus: {},
  PickedStatus: { status: Status },
  ClosedMenu: {},
  ClosedPanel: {},
  ChangedStatus: { change: StatusChange },
  FailedStatus: { change: StatusChange },
  PressedUndo: {},
  PressedRetry: {},
  DismissedToast: {},
});

const Message = MyIssuesMessage;

/** The focused Issue, or the first one when nothing is focused yet. */
const focusedIndex = (rows: readonly Issue[], focused: IssueId | null) =>
  Math.max(
    0,
    rows.findIndex((issue) => issue.id === focused)
  );

const rowsOf = (
  issues: AsyncResult.AsyncResult<readonly Issue[], unknown>,
  connections: AsyncResult.AsyncResult<readonly Connection[], unknown>
) =>
  AsyncResult.isSuccess(issues)
    ? groupIssues(
        issues.value,
        AsyncResult.isSuccess(connections) ? connections.value : []
      ).flatMap((group) => group.issues)
    : [];

const scroll = HtmlCommand.scrollIntoView(
  FocusedRow,
  () => Message.ScrolledToFocus(),
  { block: "nearest" }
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
 * Where focus goes when the focused row leaves the list (Done or Canceled):
 * the next row, or the previous one at the end.
 */
export const focusAfterLeaving = (
  rows: readonly Issue[],
  leaving: IssueId
): IssueId | null => {
  const index = rows.findIndex((issue) => issue.id === leaving);

  if (index === -1) {
    return leaving;
  }

  return (rows[index + 1] ?? rows[index - 1])?.id ?? null;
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

/**
 * My Issues: open Issues assigned to the User in every Connection. There
 * is always exactly one focused row. `j`/`k` move it, `Enter` opens the
 * detail panel, `s` changes Status, `m` writes a Comment and `o` opens the
 * Issue in its Provider.
 */
export const MyIssuesNoDeps = Html.component({
  name: "MyIssues",
  props: Schema.Struct({
    active: Schema.Boolean,
    mod: ModKey,
    request: Schema.NullOr(IssueRequest),
  }),
  model: Schema.Struct({
    focused: Schema.NullOr(IssueId),
    panel: Schema.Boolean,
    /** Bumped by `m`, so the panel focuses its Comment box again. */
    compose: Schema.Int,
    menu: Schema.Boolean,
    toast: Schema.NullOr(Toast),
  }),
  message: MyIssuesMessage,
  queries: {
    issues: { query: ListMyIssues, args: () => ({}) },
    connections: { query: ListConnections, args: () => ({}) },
  },
}).make({
  init: () => ({
    focused: null,
    panel: false,
    compose: 0,
    menu: false,
    toast: null,
  }),
  onPropsChange: (props, previous) =>
    props.request !== null && props.request.seq !== previous.request?.seq
      ? Message.Requested({ action: props.request.action })
      : undefined,
  update: {
    PressedNext: ($) => {
      const rows = rowsOf($.queries.issues, $.queries.connections);

      const next =
        rows[
          Math.min(focusedIndex(rows, $.model.focused) + 1, rows.length - 1)
        ];

      return next === undefined
        ? $.model
        : $.set({ ...$.model, focused: next.id, compose: 0 }).run(scroll);
    },
    PressedPrevious: ($) => {
      const rows = rowsOf($.queries.issues, $.queries.connections);

      const previous =
        rows[Math.max(focusedIndex(rows, $.model.focused) - 1, 0)];

      return previous === undefined
        ? $.model
        : $.set({ ...$.model, focused: previous.id, compose: 0 }).run(scroll);
    },
    PressedEscape: ($) => $.evolve({ panel: false, compose: 0 }),
    Requested: ($, { action }) => {
      const rows = rowsOf($.queries.issues, $.queries.connections);
      const issue = rows[focusedIndex(rows, $.model.focused)];

      if (issue === undefined) {
        return $.model;
      }

      const focused = $.evolve({ focused: issue.id });

      switch (action) {
        case "detail": {
          return focused.evolve({ panel: true });
        }

        case "status": {
          return focused.evolve({ menu: true });
        }

        case "comment": {
          return focused.evolve({ panel: true, compose: (n) => n + 1 });
        }

        case "open": {
          return focused.run(OpenInNewTab.make({ url: issue.url }));
        }

        default: {
          return focused;
        }
      }
    },
    // A click or tap opens the panel, so touch reaches it without Enter.
    ClickedRow: ($, { id }) => $.evolve({ focused: id, panel: true }),
    ScrolledToFocus: ($) => $.model,
    PickedStatus: ($, { status }) => {
      const rows = rowsOf($.queries.issues, $.queries.connections);
      const issue = rows[focusedIndex(rows, $.model.focused)];
      const closed = $.evolve({ menu: false });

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
            : focusAfterLeaving(rows, issue.id),
        })
        .run(changeStatus(change), scroll);
    },
    ClosedMenu: ($) => $.evolve({ menu: false }),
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

      const rows = rowsOf($.queries.issues, $.queries.connections);

      return $.evolve({
        toast: null,
        focused: isOpenCategory(toast.change.to.category)
          ? toast.change.issueId
          : focusAfterLeaving(rows, toast.change.issueId),
      }).run(changeStatus(toast.change));
    },
    DismissedToast: ($) => $.evolve({ toast: null }),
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
    ...(props.active && !model.menu
      ? [
          HtmlSubscription.keySequences([
            { key: "j", message: Message.PressedNext() },
            { key: "ArrowDown", message: Message.PressedNext() },
            { key: "k", message: Message.PressedPrevious() },
            { key: "ArrowUp", message: Message.PressedPrevious() },
            { key: "o", message: Message.Requested({ action: "open" }) },
            { key: "Enter", message: Message.Requested({ action: "detail" }) },
            { key: "s", message: Message.Requested({ action: "status" }) },
            { key: "m", message: Message.Requested({ action: "comment" }) },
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
    const connections = AsyncResult.isSuccess(h.queries.connections)
      ? h.queries.connections.value
      : [];

    const labels = new Map(
      connections.map((c) => [
        c.id,
        `${c.label} · ${providerNames[c.provider]}`,
      ])
    );

    const groups = AsyncResult.isSuccess(h.queries.issues)
      ? groupIssues(h.queries.issues.value, connections)
      : [];

    const rows = groups.flatMap((group) => group.issues);
    const focusedIssue = rows[focusedIndex(rows, model.focused)];
    const focused = focusedIssue?.id;

    const header = h.header
      .class("view-header")
      .children(
        h.div
          .class("view-heading")
          .children(
            h.h1
              .class("view-title")
              .attr("id", "view-title")
              .children("My Issues"),
            AsyncResult.isSuccess(h.queries.issues)
              ? h.span.class("view-count").children(String(rows.length))
              : null
          )
      );

    const body = AsyncResult.match(h.queries.issues, {
      onInitial: () => skeleton(h),
      onFailure: () =>
        h.p
          .class("alert view-note")
          .attr("role", "alert")
          .children("Couldn't load your Issues. Reload to try again."),
      onSuccess: () => {
        if (rows.length === 0) {
          return connections.length === 0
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

        return groups.map((group) =>
          h.section
            .key(group.category)
            .class("issue-group")
            .attr("aria-labelledby", `group-${group.category}`)
            .children(
              h.h2
                .class("issue-group-title")
                .attrs({
                  id: `group-${group.category}`,
                  "data-category": group.category,
                })
                .children(
                  h.span.class("status-icon").attr("aria-hidden", "true"),
                  group.label,
                  h.span.class("count").children(String(group.issues.length))
                ),
              h.ul
                .class("issue-list")
                .attr("role", "listbox")
                .attr("aria-label", group.label)
                .children(
                  group.issues.map((issue) => {
                    const row = h.li
                      .key(issue.id)
                      .class("issue-row")
                      .attrs({
                        role: "option",
                        "aria-selected": `${issue.id === focused}`,
                        "data-category": issue.status.category,
                      })
                      .on("click", Message.ClickedRow({ id: issue.id }))
                      .children(
                        h.span.class("status-icon").attr("aria-hidden", "true"),
                        h.span.class("issue-key").children(issue.key),
                        h.span.class("issue-title").children(issue.title),
                        h.span
                          .class("issue-status")
                          .children(issue.status.name),
                        h.span
                          .class("issue-connection")
                          .children(labels.get(issue.connectionId) ?? "")
                      );

                    return issue.id === focused ? row.ref(FocusedRow) : row;
                  })
                )
            )
        );
      },
    });

    const panelOpen = model.panel && focusedIssue !== undefined;

    return h.main
      .class("view")
      .attr("aria-labelledby", "view-title")
      .children(
        h.div
          .class("issue-layout")
          .attr("data-panel", panelOpen ? "open" : "closed")
          // The Status menu is modal: the list behind it is inert.
          .attr("inert", model.menu ? "" : undefined)
          .children(
            h.div.class("issue-column").children(header, body),
            panelOpen
              ? IssuePanel(h, {
                  key: focusedIssue.id,
                  props: {
                    issue: focusedIssue,
                    label: labels.get(focusedIssue.connectionId) ?? "",
                    compose: model.compose,
                    mod: h.props.mod,
                  },
                  onEmit: { Closed: () => Message.ClosedPanel() },
                })
              : null
          ),
        model.menu && focusedIssue !== undefined
          ? Backdrop(
              h,
              Message.ClosedMenu(),
              StatusMenu(h, {
                key: `status-${focusedIssue.id}`,
                props: {
                  issueId: focusedIssue.id,
                  current: focusedIssue.status.externalId,
                },
                onEmit: {
                  Picked: ({ status }) => Message.PickedStatus({ status }),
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
