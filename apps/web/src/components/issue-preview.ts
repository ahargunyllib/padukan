import { Issue } from "@padukan/domain";
import { Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { IssueDetailQuery } from "#api/queries/issue-detail";
import { priorityIcon } from "#components/issue-layouts";
import { priorityLabel, priorityValue } from "#domain/issue-view";
import { MarkdownText } from "#kit/markdown";

const assigneeText: Record<Issue["assignee"], string> = {
  identity: "Assigned to you",
  someone: "Assigned to someone else",
  nobody: "Unassigned",
};

/** A due date as the Provider stores it (`YYYY-MM-DD`), in the reader's words. */
const dueText = (day: string) => {
  const date = new Date(`${day}T00:00:00`);

  return Number.isNaN(date.getTime())
    ? `Due ${day}`
    : `Due ${date.toLocaleDateString(undefined, { dateStyle: "medium" })}`;
};

/**
 * What hovering an Issue shows: its whole title, its facts and the start of
 * its description. The description is read live from the Provider, so the
 * card opens only after the pointer rests on the Issue.
 */
export const IssuePreviewNoDeps = Html.component({
  name: "IssuePreview",
  props: Schema.Struct({
    issue: Issue,
    label: Schema.String,
    /** Whether the Issue is in today's Day Plan. */
    planned: Schema.Boolean,
  }),
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
  queries: {
    detail: {
      query: IssueDetailQuery,
      args: ($) => ({ params: { id: $.props.issue.id } }),
    },
  },
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const { issue } = h.props;
    const priority = priorityValue(issue);

    return h.div.class("issue-preview").children(
      h.p
        .class("issue-preview-meta")
        .children(
          h.span.class("issue-key").children(issue.key),
          h.span.children(issue.sourceName),
          h.span.children(h.props.label)
        ),
      h.p.class("issue-preview-title").children(issue.title),
      h.p.class("issue-preview-facts").children(
        h.span
          .class("issue-preview-status")
          .attr("data-category", issue.status.category)
          .children(
            h.span.class("status-icon").attr("aria-hidden", "true"),
            issue.status.name
          ),
        h.span
          .class("issue-preview-priority")
          .children(priorityIcon(h, issue), priorityLabel(priority)),
        h.span.children(assigneeText[issue.assignee]),
        Option.match(issue.dueOn, {
          onNone: () => null,
          onSome: (day) => h.span.children(dueText(day)),
        }),
        h.props.planned ? h.span.class("issue-planned").children("Today") : null
      ),
      AsyncResult.match(h.queries.detail, {
        onInitial: () =>
          h.p.class("issue-preview-description muted").children("Loading…"),
        onFailure: () =>
          h.p
            .class("issue-preview-description muted")
            .children("Couldn't load the description."),
        onSuccess: ({ value: detail }) =>
          Option.match(detail.description, {
            onNone: () =>
              h.p
                .class("issue-preview-description muted")
                .children("No description."),
            onSome: (text) =>
              MarkdownText(h, text).class(
                "issue-preview-description issue-preview-markdown"
              ),
          }),
      }),
      h.p
        .class("issue-preview-hint")
        .children("Click for details · right-click for Actions")
    );
  },
});

export const IssuePreview = IssuePreviewNoDeps.pipe(
  Component.provide(IssueDetailQuery.layer)
);
