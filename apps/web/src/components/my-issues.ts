import type { Connection, Issue, StatusCategory } from "@padukan/domain";
import { IssueId } from "@padukan/domain";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";

import { ListConnections } from "#api/queries/list-connections";
import { ListMyIssues } from "#api/queries/list-my-issues";
import { OpenInNewTab } from "#domain/browser";
import { providerNames } from "#domain/provider";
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

export const MyIssuesMessage = UiSchema.TaggedEnum({
  PressedNext: {},
  PressedPrevious: {},
  PressedOpen: {},
  ClickedRow: { id: IssueId },
  ScrolledToFocus: {},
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

/**
 * My Issues: open Issues assigned to the User in every Connection. There
 * is always exactly one focused row; `j`/`k` move it and `o` opens it in
 * its Provider.
 */
export const MyIssuesNoDeps = Html.component({
  name: "MyIssues",
  props: Schema.Struct({ active: Schema.Boolean }),
  model: Schema.Struct({ focused: Schema.NullOr(IssueId) }),
  message: MyIssuesMessage,
  queries: {
    issues: { query: ListMyIssues, args: () => ({}) },
    connections: { query: ListConnections, args: () => ({}) },
  },
}).make({
  init: () => ({ focused: null }),
  update: {
    PressedNext: ($) => {
      const rows = rowsOf($.queries.issues, $.queries.connections);

      const next =
        rows[
          Math.min(focusedIndex(rows, $.model.focused) + 1, rows.length - 1)
        ];

      return next === undefined
        ? $.model
        : $.set({ focused: next.id }).run(scroll);
    },
    PressedPrevious: ($) => {
      const rows = rowsOf($.queries.issues, $.queries.connections);

      const previous =
        rows[Math.max(focusedIndex(rows, $.model.focused) - 1, 0)];

      return previous === undefined
        ? $.model
        : $.set({ focused: previous.id }).run(scroll);
    },
    PressedOpen: ($) => {
      const rows = rowsOf($.queries.issues, $.queries.connections);
      const issue = rows[focusedIndex(rows, $.model.focused)];

      return issue === undefined
        ? $.model
        : $.run(OpenInNewTab.make({ url: issue.url }));
    },
    ClickedRow: ($, { id }) => $.set({ focused: id }),
    ScrolledToFocus: ($) => $.model,
  },
  subscriptions: ({ props }) =>
    props.active
      ? [
          HtmlSubscription.keySequences([
            { key: "j", message: Message.PressedNext() },
            { key: "ArrowDown", message: Message.PressedNext() },
            { key: "k", message: Message.PressedPrevious() },
            { key: "ArrowUp", message: Message.PressedPrevious() },
            { key: "o", message: Message.PressedOpen() },
          ]),
        ]
      : [],
  view: (h, model) =>
    h.main
      .class("view")
      .attr("aria-labelledby", "view-title")
      .children(
        h.h1.class("view-title").attr("id", "view-title").children("My Issues"),
        AsyncResult.match(h.queries.issues, {
          onInitial: () => h.p.class("muted view-note").children("Loading…"),
          onFailure: () =>
            h.p
              .class("alert")
              .attr("role", "alert")
              .children("Couldn't load your Issues. Reload to try again."),
          onSuccess: ({ value: issues }) => {
            const connections = AsyncResult.isSuccess(h.queries.connections)
              ? h.queries.connections.value
              : [];

            const labels = new Map(
              connections.map((c) => [
                c.id,
                `${c.label} · ${providerNames[c.provider]}`,
              ])
            );

            const groups = groupIssues(issues, connections);
            const rows = groups.flatMap((group) => group.issues);
            const focused = rows[focusedIndex(rows, model.focused)]?.id;

            if (rows.length === 0) {
              return h.div
                .class("empty")
                .children(
                  connections.length === 0
                    ? [
                        h.p.children("No workspace connected yet."),
                        h.p.children(
                          h.a
                            .attr("href", AppRoute.Connections.href({}))
                            .children("Connect a Linear workspace"),
                          " to see the Issues assigned to you."
                        ),
                      ]
                    : [
                        h.p.children("Nothing open is assigned to you."),
                        h.p
                          .class("muted")
                          .children(
                            "New Issues show up here within a minute of being assigned."
                          ),
                      ]
                );
            }

            return h.div.class("issue-groups").children(
              groups.map((group) =>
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
                        group.label,
                        h.span
                          .class("count")
                          .children(String(group.issues.length))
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
                              h.span
                                .class("status-dot")
                                .attr("aria-hidden", "true"),
                              h.span.class("issue-key").children(issue.key),
                              h.a
                                .class("issue-title")
                                .attrs({
                                  href: issue.url,
                                  target: "_blank",
                                  rel: "noopener noreferrer external",
                                  tabindex: "-1",
                                })
                                .children(issue.title),
                              h.span
                                .class("issue-status")
                                .children(issue.status.name),
                              h.span
                                .class("issue-connection")
                                .children(labels.get(issue.connectionId) ?? "")
                            );

                          return issue.id === focused
                            ? row.ref(FocusedRow)
                            : row;
                        })
                      )
                  )
              )
            );
          },
        })
      ),
});

export const MyIssues = MyIssuesNoDeps.pipe(
  Component.provide(ListMyIssues.layer),
  Component.provide(ListConnections.layer)
);
