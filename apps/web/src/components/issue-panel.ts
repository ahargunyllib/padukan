import { Issue, IssueId } from "@padukan/domain";
import { DateTime, Effect, Option, Predicate, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import type { View } from "effect/ui";
import { Html, HtmlCommand, HtmlKeyboard } from "effect/ui/html";

import { AddComment } from "#api/add-comment";
import { MarkRead } from "#api/mark-read";
import { IssueDetailQuery } from "#api/queries/issue-detail";
import { assigneeLabels, priorityIcon } from "#components/issue-layouts";
import { priorityLabel, priorityValue } from "#domain/issue-view";
import { RememberIssue } from "#domain/recent-issues";
import { blockedText, subIssueText } from "#domain/relations";
import { formatKeys, ModKey, shortcuts } from "#domain/shortcut";
import { staleText } from "#domain/stale";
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
import { MarkdownText } from "#kit/markdown";

/** The Actions the panel offers as buttons, each the same as its key. */
export const PanelAction = Schema.Literals([
  "plan",
  "status",
  "assign",
  "open",
]);

export type PanelAction = typeof PanelAction.Type;

export const IssuePanelMessage = UiSchema.TaggedEnum({
  ClickedAction: { action: PanelAction },
  UpdatedDraft: { value: Schema.String },
  PressedSend: {},
  PressedLeaveDraft: {},
  RequestedCompose: {},
  ClickedClose: {},
  Sent: {},
  FailedSend: {},
  /** Opening an unread Issue's details read it; it stays open either way. */
  MarkedRead: {},
  MovedFocus: {},
  ClickedRetry: {},
  EnteredHint: { hint: Hint },
  LeftHint: { anchor: Schema.String },
  ElapsedHint: {},
  CooledHint: {},
});

export const IssuePanelEvents = UiSchema.TaggedEnum({
  Closed: {},
  Requested: { action: PanelAction },
});

const Message = IssuePanelMessage;

const hintEvents: HintEvents<typeof IssuePanelMessage.Type> = {
  enter: (item) => Message.EnteredHint({ hint: item }),
  leave: (anchor) => Message.LeftHint({ anchor }),
};

const CommentBox = Html.ref("CommentBox", "textarea");

const PanelRoot = Html.ref("IssuePanel", "aside");

const focusCommentBox = HtmlCommand.focus(CommentBox, () =>
  Message.MovedFocus()
);

/**
 * Whether the panel covers the whole screen, as on a phone. There it takes
 * focus as it opens; on a wider screen the list keeps it, for `j` and `k`.
 */
const coversScreen = () =>
  Predicate.isFunction(globalThis.matchMedia) &&
  globalThis.matchMedia("(max-width: 720px)").matches;

/** Reads the Issue's description and Comments from its Provider again. */
const RetryDetail = Command.make(
  "web/RetryIssueDetail",
  { args: { id: IssueId } },
  ({ id }) =>
    IssueDetailQuery.invalidate({ params: { id } }).pipe(
      Effect.as(Component.noop)
    )
);

/** Widths of the description's placeholder lines, as a paragraph runs. */
const skeletonLines = [94, 88, 91, 54];

/** `⌘Enter` sends from inside the box; `Esc` leaves it. */
const commentKeys = HtmlKeyboard.shortcuts([
  {
    key: "Enter",
    mod: true,
    message: Message.PressedSend(),
    whileTyping: true,
  },
  { key: "Escape", message: Message.PressedLeaveDraft(), whileTyping: true },
]);

const when = (at: DateTime.Utc) =>
  DateTime.formatLocal(at, { dateStyle: "medium", timeStyle: "short" });

/** A due date as the Provider stores it (`YYYY-MM-DD`), in the reader's words. */
const dueText = (day: string) => {
  const date = new Date(`${day}T00:00:00`);

  return Number.isNaN(date.getTime())
    ? day
    : date.toLocaleDateString(undefined, { dateStyle: "medium" });
};

/** One row of the panel's properties: a name and its value. */
const property = <M>(
  h: Html.H<M>,
  name: string,
  value: View.Content<M> | string
) =>
  h.div
    .key(name)
    .class("issue-property")
    .children(h.dt.children(name), h.dd.children(value));

/**
 * A property the panel can change, such as Status: its value is the button,
 * as in Linear. A click sends what the key does; the tooltip names the key.
 */
const propertyButton = <M>(
  h: Html.H<M>,
  options: {
    readonly anchor: string;
    readonly name: string;
    readonly value: string;
    readonly action: string;
    readonly keys: readonly string[];
    readonly onClick: M;
  },
  events: HintEvents<M>
) =>
  withHint(
    h.button.class("issue-property-button").attrs({
      type: "button",
      "aria-label": `${options.name}: ${options.value}. ${options.action}`,
    }),
    hint(options.anchor, options.action, options.keys),
    events
  ).on("click", options.onClick);

/** A button for one of the panel's Actions, with its key beside it. */
const actionButton = <M>(
  h: Html.H<M>,
  label: string,
  keys: readonly string[],
  mod: ModKey,
  onClick: M
) =>
  h.button
    .class("button")
    .attr("type", "button")
    .on("click", onClick)
    .children(label, Keycaps(h, keys, mod));

/**
 * The detail panel: the focused Issue's description and Comments, read live
 * from its Provider, and a box to write a Comment. Its buttons add the Issue
 * to today's Day Plan and open it in its Provider; its Status and assignee
 * are buttons that change them. They serve whoever reaches for the pointer
 * instead of `t`, `o`, `s` and `a`.
 */
export const IssuePanelNoDeps = Html.component({
  name: "IssuePanel",
  props: Schema.Struct({
    issue: Issue,
    label: Schema.String,
    /** Above 0 focuses the Comment box; each change focuses it again. */
    compose: Schema.Int,
    mod: ModKey,
    /** Whether the Issue is in today's Day Plan. */
    planned: Schema.Boolean,
    /** Names the Provider, for "Open in GitHub". */
    providerName: Schema.String,
  }),
  model: Schema.Struct({
    draft: Schema.String,
    sending: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
    /** The tooltip the pointer rests on. */
    hint: Hover(Hint),
  }),
  message: IssuePanelMessage,
  events: IssuePanelEvents,
  queries: {
    detail: {
      query: IssueDetailQuery,
      args: ($) => ({ params: { id: $.props.issue.id } }),
    },
  },
}).make({
  init: ($) => {
    const model = $.set({
      draft: "",
      sending: false,
      error: null,
      hint: noHover,
    });

    // Showing its details is reading it (ADR 0012). `u` marks it unread
    // again without closing the panel.
    const read = $.props.issue.unread
      ? [
          MarkRead.make({
            payload: { issueIds: [$.props.issue.id], unread: false },
          }).pipe(
            Command.match({
              onSuccess: () => Message.MarkedRead(),
              onFailure: () => Message.MarkedRead(),
            })
          ),
        ]
      : [];

    // The palette lists the Issues whose details were opened last.
    const remember = RememberIssue.make({ issue: $.props.issue });

    if ($.props.compose > 0) {
      return model.run(remember, ...read, focusCommentBox);
    }

    return coversScreen()
      ? model.run(
          remember,
          ...read,
          HtmlCommand.focus(PanelRoot, () => Message.MovedFocus(), {
            preventScroll: true,
          })
        )
      : model.run(remember, ...read);
  },
  onPropsChange: (props, previous) =>
    props.compose > previous.compose ? Message.RequestedCompose() : undefined,
  update: {
    ClickedAction: ($, { action }) =>
      $.emit(IssuePanelEvents.Requested({ action })),
    UpdatedDraft: ($, { value }) => $.evolve({ draft: value }),
    PressedSend: ($) => {
      const body = $.model.draft.trim();

      if (body === "" || $.model.sending) {
        return $.model;
      }

      return $.evolve({ sending: true, error: null }).run(
        AddComment.make({
          params: { id: $.props.issue.id },
          payload: { body },
        }).pipe(
          Command.match({
            onSuccess: () => Message.Sent(),
            onFailure: () => Message.FailedSend(),
          })
        )
      );
    },
    PressedLeaveDraft: ($) =>
      $.run(HtmlCommand.blur(CommentBox, () => Message.MovedFocus())),
    RequestedCompose: ($) => $.run(focusCommentBox),
    ClickedClose: ($) => $.emit(IssuePanelEvents.Closed()),
    Sent: ($) => $.evolve({ draft: "", sending: false }),
    // The draft stays, so sending again is one key away.
    MarkedRead: ($) => $.model,
    FailedSend: ($) =>
      $.evolve({
        sending: false,
        error: `Couldn’t add the Comment. Press ${formatKeys(shortcuts.send.keys, $.props.mod)} to try again.`,
      }),
    MovedFocus: ($) => $.model,
    ClickedRetry: ($) => $.run(RetryDetail.make({ id: $.props.issue.id })),
    EnteredHint: ($, { hint: item }) =>
      $.evolve({
        hint: (hover) => hoverEntered(hover, item, { instantWhenWarm: true }),
      }),
    LeftHint: ($, { anchor }) =>
      $.evolve({ hint: (hover) => hoverLeft(hover, anchor) }),
    ElapsedHint: ($) => $.evolve({ hint: hoverElapsed }),
    CooledHint: ($) => $.evolve({ hint: hoverCooled }),
  },
  subscriptions: ({ model }) =>
    hoverSubscriptions("hint", model.hint, {
      delay: HINT_DELAY,
      onElapsed: Message.ElapsedHint(),
      onCooled: Message.CooledHint(),
    }),
  view: (h, model) => {
    const { issue } = h.props;
    const { sending } = model;

    // `tabindex` lets it take focus as it opens over a phone's screen.
    return h.aside
      .ref(PanelRoot)
      .class("issue-panel")
      .attrs({ "aria-label": `${issue.key} details`, tabindex: "-1" })
      .children(
        h.header.class("issue-panel-header").children(
          // The Source is a property below, beside its Connection.
          h.p
            .class("issue-panel-meta")
            .children(h.span.class("issue-key").children(issue.key)),
          withHint(
            h.button
              .class("button button-quiet")
              .attrs({ type: "button", "aria-label": "Close details" }),
            hint("hint-panel-close", "Close the details", shortcuts.close.keys),
            hintEvents
          )
            .on("click", Message.ClickedClose())
            .children("Close", h.kbd.children("Esc"))
        ),
        h.h2.class("issue-panel-title").children(
          Option.match(issue.url, {
            // A Native Issue lives only in Padukan.
            onNone: () => issue.title,
            onSome: (url) =>
              withHint(
                h.a.attrs({
                  href: url,
                  target: "_blank",
                  rel: "noopener noreferrer external",
                }),
                hint(
                  "hint-panel-title",
                  `Open in ${h.props.providerName} (new tab)`,
                  shortcuts.open.keys,
                  "bottom"
                ),
                hintEvents
              ).children(issue.title),
          })
        ),
        h.div
          .class("issue-panel-actions")
          .attrs({ role: "toolbar", "aria-label": `${issue.key} Actions` })
          .children(
            actionButton(
              h,
              h.props.planned ? "Remove from Today" : "Add to Today",
              shortcuts.plan.keys,
              h.props.mod,
              Message.ClickedAction({ action: "plan" })
            ),
            Option.isSome(issue.url)
              ? actionButton(
                  h,
                  `Open in ${h.props.providerName}`,
                  shortcuts.open.keys,
                  h.props.mod,
                  Message.ClickedAction({ action: "open" })
                )
              : null
          ),
        h.dl.class("issue-properties").children(
          property(
            h,
            "Status",
            propertyButton(
              h,
              {
                anchor: "hint-panel-status",
                name: "Status",
                value: issue.status.name,
                action: "Change Status",
                keys: shortcuts.changeStatus.keys,
                onClick: Message.ClickedAction({ action: "status" }),
              },
              hintEvents
            )
              .attr("data-category", issue.status.category)
              .children(
                h.span.class("status-icon").attr("aria-hidden", "true"),
                h.span.class("issue-property-value").children(issue.status.name)
              )
          ),
          property(
            h,
            "Priority",
            h.span
              .class("priority")
              .attr("data-priority", priorityValue(issue))
              .children(
                priorityIcon(h, issue),
                priorityLabel(priorityValue(issue))
              )
          ),
          property(
            h,
            "Assignee",
            propertyButton(
              h,
              {
                anchor: "hint-panel-assignee",
                name: "Assignee",
                value: assigneeLabels[issue.assignee],
                action: "Change assignee",
                keys: shortcuts.assign.keys,
                onClick: Message.ClickedAction({ action: "assign" }),
              },
              hintEvents
            )
              .attr("data-empty", issue.assignee === "nobody" ? "" : undefined)
              .children(
                h.span
                  .class("issue-property-value")
                  .children(assigneeLabels[issue.assignee])
              )
          ),
          Option.match(issue.dueOn, {
            onNone: () => null,
            onSome: (day) =>
              property(
                h,
                "Due",
                h.time.attr("datetime", day).children(dueText(day))
              ),
          }),
          Option.match(staleText(issue), {
            onNone: () => null,
            onSome: (text) => property(h, "Stale", text),
          }),
          Option.match(blockedText(issue), {
            onNone: () => null,
            onSome: (text) => property(h, "Blocked", text),
          }),
          Option.match(subIssueText(issue), {
            onNone: () => null,
            onSome: ({ long }) => property(h, "Sub-issues", long),
          }),
          property(h, "Source", issue.sourceName),
          property(h, "Connection", h.props.label),
          property(
            h,
            "Updated",
            h.time
              .attr("datetime", DateTime.formatIso(issue.updatedAt))
              .children(when(issue.updatedAt))
          )
        ),
        AsyncResult.match(h.queries.detail, {
          // The description's and Comments' shape, so nothing jumps as
          // `j` and `k` move the panel from Issue to Issue.
          onInitial: () =>
            h.div
              .class("issue-panel-loading")
              .attr("aria-busy", "true")
              .children(
                h.p.class("visually-hidden").children("Loading…"),
                h.div
                  .class("issue-panel-skeleton")
                  .attr("aria-hidden", "true")
                  .children(
                    skeletonLines.map((width, index) =>
                      h.span
                        .key(String(index))
                        .class("skeleton-bar")
                        .attr("style", `width: ${width}%`)
                    )
                  ),
                h.h3
                  .class("issue-panel-section")
                  .attr("aria-hidden", "true")
                  .children("Comments"),
                h.span.class("skeleton-block").attr("aria-hidden", "true")
              ),
          onFailure: ({ waiting }) =>
            h.div.class("issue-panel-failure").children(
              h.p
                .class("alert")
                .attr("role", "alert")
                .children("Couldn’t load the details from its Provider."),
              h.button
                .class("button")
                .attrs({
                  type: "button",
                  "aria-busy": waiting ? "true" : undefined,
                })
                .on("click", Message.ClickedRetry())
                .children(waiting ? "Trying again…" : "Try again")
            ),
          onSuccess: ({ value: detail }) => [
            Option.match(detail.description, {
              onNone: () => h.p.class("muted").children("No description."),
              onSome: (text) =>
                MarkdownText(h, text).class("issue-description"),
            }),
            h.h3
              .class("issue-panel-section")
              .attr("id", "comments-title")
              .children(
                "Comments",
                h.span.class("count").children(String(detail.comments.length))
              ),
            detail.comments.length === 0
              ? h.p.class("muted").children("No Comments yet.")
              : h.ol.class("comment-list").children(
                  detail.comments.map((comment) =>
                    h.li
                      .key(comment.externalId)
                      .class("comment")
                      .children(
                        h.p
                          .class("comment-meta")
                          .children(
                            h.span
                              .class("comment-author")
                              .children(comment.authorName),
                            h.time
                              .attr(
                                "datetime",
                                DateTime.formatIso(comment.createdAt)
                              )
                              .children(when(comment.createdAt))
                          ),
                        MarkdownText(h, comment.body).class("comment-body")
                      )
                  )
                ),
          ],
        }),
        h.form
          .class("comment-form")
          .on("submit", Message.PressedSend(), { preventDefault: true })
          .children(
            h.label
              .class("visually-hidden")
              .attr("for", "comment-box")
              .children("Write a Comment"),
            h.textarea
              .ref(CommentBox)
              .class("input comment-box")
              .attrs({
                id: "comment-box",
                rows: "3",
                placeholder: "Write a Comment…",
                "aria-busy": sending ? "true" : undefined,
              })
              .value(model.draft)
              .on("input", ({ value }) => Message.UpdatedDraft({ value }))
              .on("keydown", commentKeys, { preventDefault: true }),
            model.error === null
              ? null
              : h.p.class("alert").attr("role", "alert").children(model.error),
            h.div.class("comment-actions").children(
              h.span
                .class("form-hint")
                .children(
                  Keycaps(h, shortcuts.send.keys, h.props.mod),
                  " to send"
                ),
              h.button
                .class("button")
                .attr("type", "submit")
                .children(sending ? "Sending…" : "Comment")
            )
          ),
        HintPopup(
          h,
          model.hint.shown,
          h.props.mod,
          Message.MovedFocus(),
          model.hint.warm
        )
      );
  },
});

export const IssuePanel = IssuePanelNoDeps.pipe(
  Component.provide(IssueDetailQuery.layer),
  Component.provide(AddComment.layer),
  Component.provide(MarkRead.layer)
);
