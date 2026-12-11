import { Issue, PlanDate } from "@padukan/domain";
import { Predicate, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand, HtmlKeyboard } from "effect/ui/html";

import { AddToDayPlan } from "#api/add-to-day-plan";
import { planDateLabel } from "#domain/day-plan";
import { isOpenCategory } from "#domain/status";

/** The Issues of today's plan, split into what got done and what is left. */
export const wrapUpOf = (issues: readonly Issue[]) => ({
  done: issues.filter((issue) => issue.status.category === "done"),
  unfinished: issues.filter((issue) => isOpenCategory(issue.status.category)),
});

const issueCount = (count: number) =>
  count === 1 ? "1 Issue" : `${count} Issues`;

export const WrapUpMessage = UiSchema.TaggedEnum({
  ClickedMove: {},
  ClickedClose: {},
  Moved: {},
  FailedMove: { full: Schema.Boolean },
  MovedFocus: {},
});

export const WrapUpEvents = UiSchema.TaggedEnum({
  Closed: {},
  /** The unfinished Issues are in tomorrow's plan; `text` says so. */
  Moved: { text: Schema.String },
});

const Message = WrapUpMessage;

const MoveButton = Html.ref("WrapUpMoveButton", "button");
const CloseButton = Html.ref("WrapUpCloseButton", "button");

const closeKeys = HtmlKeyboard.shortcuts([
  { key: "Escape", message: Message.ClickedClose(), whileTyping: true },
]);

const issueList = <M>(h: Html.H<M>, label: string, issues: readonly Issue[]) =>
  issues.length === 0
    ? null
    : h.section
        .class("wrap-up-section")
        .children(
          h.h3
            .class("wrap-up-heading")
            .children(
              label,
              " ",
              h.span.class("count").children(String(issues.length))
            ),
          h.ul
            .class("leftover-list")
            .children(
              issues.map((issue) =>
                h.li
                  .key(issue.id)
                  .class("leftover-item")
                  .attr("data-category", issue.status.category)
                  .children(
                    h.span.class("status-icon").attr("aria-hidden", "true"),
                    h.span.class("issue-key").children(issue.key),
                    h.span.class("issue-title").children(issue.title),
                    h.span.class("issue-status").children(issue.status.name)
                  )
              )
            )
        );

/**
 * The end-of-day review of today's Day Plan, `⇧W` in Today: what got done,
 * and what is unfinished, with a button that adds the unfinished Issues to
 * tomorrow's plan. Today's plan stays as it was. It opens on that button
 * when there is something to move, else on Close.
 */
export const WrapUpDialogNoDeps = Html.component({
  name: "WrapUpDialog",
  props: Schema.Struct({
    /** Today's planned Issues, in plan order. */
    issues: Schema.Array(Issue),
    today: PlanDate,
    tomorrow: PlanDate,
  }),
  model: Schema.Struct({
    moving: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  message: WrapUpMessage,
  events: WrapUpEvents,
}).make({
  init: ($) =>
    $.set({ moving: false, error: null }).run(
      wrapUpOf($.props.issues).unfinished.length > 0
        ? HtmlCommand.focus(MoveButton, () => Message.MovedFocus())
        : HtmlCommand.focus(CloseButton, () => Message.MovedFocus())
    ),
  update: {
    ClickedMove: ($) => {
      const { unfinished } = wrapUpOf($.props.issues);

      if (unfinished.length === 0 || $.model.moving) {
        return $.model;
      }

      return $.evolve({ moving: true, error: null }).run(
        AddToDayPlan.make({
          params: { date: $.props.tomorrow },
          payload: { issueIds: unfinished.map((issue) => issue.id) },
        }).pipe(
          Command.match({
            onSuccess: () => Message.Moved(),
            onFailure: (error) =>
              Message.FailedMove({
                full: Predicate.isTagged(error, "DayPlanFull"),
              }),
          })
        )
      );
    },
    ClickedClose: ($) => $.emit(WrapUpEvents.Closed()),
    Moved: ($) =>
      $.evolve({ moving: false }).emit(
        WrapUpEvents.Moved({
          text: `Moved ${issueCount(wrapUpOf($.props.issues).unfinished.length)} to ${planDateLabel($.props.tomorrow)}.`,
        })
      ),
    FailedMove: ($, { full }) =>
      $.evolve({
        moving: false,
        error: full
          ? "Tomorrow's Day Plan can't hold them all. Take some out of it first."
          : "Couldn't move the Issues to tomorrow. Check your connection and try again.",
      }),
    MovedFocus: ($) => $.model,
  },
  view: (h, model) => {
    const { done, unfinished } = wrapUpOf(h.props.issues);

    const summary =
      h.props.issues.length === 0
        ? "Today's Day Plan is empty."
        : `${issueCount(done.length)} done, ${unfinished.length} unfinished.`;

    return h.div
      .class("dialog wrap-up")
      .attrs({
        role: "dialog",
        "aria-modal": "true",
        "aria-labelledby": "wrap-up-title",
      })
      .on("keydown", closeKeys)
      .children(
        h.h2
          .attr("id", "wrap-up-title")
          .children(`Wrap up ${planDateLabel(h.props.today)}`),
        h.p.class("muted").children(summary),
        issueList(h, "Done", done),
        issueList(h, "Not finished", unfinished),
        model.error === null
          ? null
          : h.p.class("alert").attr("role", "alert").children(model.error),
        h.div.class("dialog-actions").children(
          h.button
            .ref(CloseButton)
            .class("button button-quiet")
            .attr("type", "button")
            .on("click", Message.ClickedClose())
            .children("Close"),
          unfinished.length === 0
            ? null
            : h.button
                .ref(MoveButton)
                .class("button button-primary")
                .attr("type", "button")
                .attr("aria-disabled", model.moving ? "true" : undefined)
                .on("click", Message.ClickedMove())
                .children(
                  model.moving
                    ? "Moving…"
                    : `Move ${issueCount(unfinished.length)} to tomorrow`
                )
        )
      );
  },
});

export const WrapUpDialog = WrapUpDialogNoDeps.pipe(
  Component.provide(AddToDayPlan.layer)
);
