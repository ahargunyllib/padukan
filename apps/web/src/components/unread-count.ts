import { Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { ListIssues, myIssuesArgs } from "#api/queries/list-issues";
import { isOpenCategory } from "#domain/status";

/**
 * How many Issues in My Issues are unread, next to its link in the sidebar
 * (ADR 0012). A snoozed Issue doesn't count until it comes back. It is
 * hidden while none are.
 */
export const UnreadCountNoDeps = Html.component({
  name: "UnreadCount",
  props: Schema.Struct({}),
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
  queries: { issues: { query: ListIssues, args: () => myIssuesArgs } },
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const count = AsyncResult.isSuccess(h.queries.issues)
      ? h.queries.issues.value.filter(
          (issue) =>
            issue.unread &&
            Option.isNone(issue.snooze) &&
            isOpenCategory(issue.status.category)
        ).length
      : 0;

    return h.span
      .class("view-count")
      .attr("hidden", count === 0 ? "" : undefined)
      .children(
        count === 0 ? null : String(count),
        count === 0 ? null : h.span.class("visually-hidden").children(" unread")
      );
  },
});

export const UnreadCount = UnreadCountNoDeps.pipe(
  Component.provide(ListIssues.layer)
);
