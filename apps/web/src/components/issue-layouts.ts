import type { Issue } from "@padukan/domain";
import { IssueId } from "@padukan/domain";
import { Option, Schema } from "effect";
import type { View } from "effect/ui";
import { Html } from "effect/ui/html";
import type { ContextMenuParts } from "effect/ui/kit";

import type { Grouping, IssueGroup } from "#domain/issue-view";
import {
  groupSelection,
  PAGE_SIZE,
  priorityLabel,
  priorityValue,
  shownCount,
} from "#domain/issue-view";
import { blockedText, subIssueText } from "#domain/relations";
import { staleText } from "#domain/stale";

/** The focused row or card, which takes DOM focus and scrolls into view. */
export const FocusedIssue = Html.ref("FocusedIssue", "div");

const ROW_ID_PREFIX = "issue-row-";

/**
 * The Issue the pointer rests on, and the element its preview is placed
 * against: a row's title, or a whole card on a Board.
 */
export const IssueHover = Schema.Struct({
  anchor: Schema.String,
  issueId: IssueId,
  side: Schema.Literals(["bottom", "right"]),
});

export type IssueHover = typeof IssueHover.Type;

/** The DOM id of an Issue's row or card, which its right-click menu reports. */
export const issueRowId = (id: IssueId) => `${ROW_ID_PREFIX}${id}`;

/** The Issue a row id names, or `null` for any other id. */
export const issueOfRowId = <I extends { readonly id: IssueId }>(
  issues: readonly I[],
  rowId: string | null
): I | undefined =>
  rowId?.startsWith(ROW_ID_PREFIX) === true
    ? issues.find((issue) => issueRowId(issue.id) === rowId)
    : undefined;

/** How a click on an Issue asks to select. */
export interface RowClick {
  readonly range: boolean;
  readonly toggle: boolean;
}

const rowClick = (event: {
  readonly shift: boolean;
  readonly meta: boolean;
  readonly ctrl: boolean;
}): RowClick => ({ range: event.shift, toggle: event.meta || event.ctrl });

/** What both layouts draw, and the messages a click sends. */
export interface IssueLayoutProps<M> {
  readonly groups: readonly IssueGroup[];
  readonly grouping: Grouping;
  /** The keys of the groups a List draws as a title only. */
  readonly collapsed: readonly string[];
  readonly focused: IssueId | null;
  /** Whether an Issue is in the selection an Action acts on. */
  readonly selected: (issue: Issue) => boolean;
  /** Whether any Issue is selected, which shows every row's checkbox. */
  readonly selecting: boolean;
  /** Whether to say who owns each Issue, for a View that mixes owners. */
  readonly showAssignee: boolean;
  /** Whether an Issue is in today's Day Plan, which its row marks. */
  readonly planned: (issue: Issue) => boolean;
  /** When a snoozed Issue comes back, such as "Until Mon, Dec 14". */
  readonly snoozeLabel: (issue: Issue) => string | null;
  /** Pages shown per group key. A group not listed shows one page. */
  readonly pages: Readonly<Record<string, number>>;
  /** Names a Connection, such as "Work · Linear". */
  readonly connectionLabel: (issue: Issue) => string;
  /** A click: `range` with ⇧ held, `toggle` with ⌘ or Ctrl held. */
  readonly onClick: (id: IssueId, click: RowClick) => M;
  readonly onShowMore: (group: string) => M;
  /** A click on a List group's title, which collapses or opens it. */
  readonly onToggleGroup: (group: string) => M;
  /** A group's checkbox: selects all of its Issues, or deselects them. */
  readonly onCheckGroup: (group: string) => M;
  /** Makes a row or card open the Issue's menu on a right click or a long press. */
  readonly menuTrigger: ContextMenuParts["trigger"];
  /** A mouse rests on an Issue, which may open its preview. */
  readonly onHover: (target: IssueHover) => M;
  /** The pointer left an Issue or pressed it. */
  readonly onUnhover: (anchor: string) => M;
  /** What a titled group's title holds after its count, such as a button. */
  readonly groupActions?: (group: IssueGroup) => View.Content<M> | null;
}

/** Sends hovers from a row or card. A touch never previews: a tap opens. */
const hoverable = <M>(props: IssueLayoutProps<M>, target: IssueHover) => ({
  enter: ({ pointerType }: { readonly pointerType: string }) =>
    pointerType === "touch" ? undefined : props.onHover(target),
  leave: props.onUnhover(target.anchor),
});

/**
 * A row's checkbox, which a mouse reveals and a Selection keeps shown. A
 * click selects or deselects the Issue and, with ⇧, the range to it. The row
 * already says whether it is selected, so the box stays out of the a11y tree.
 */
const checkbox = <M>(h: Html.H<M>, props: IssueLayoutProps<M>, issue: Issue) =>
  h.span
    .class("issue-check")
    .attr("aria-hidden", "true")
    .on("click", (event) =>
      props.onClick(issue.id, { range: event.shift, toggle: !event.shift })
    );

/**
 * A group's checkbox, in the List layout: checked when the Selection holds
 * every Issue in the group, and a dash when it holds some.
 */
const groupCheckbox = <M>(
  h: Html.H<M>,
  props: IssueLayoutProps<M>,
  group: IssueGroup
) =>
  h.span
    .class("issue-check")
    .attrs({
      "aria-hidden": "true",
      "data-checked": groupSelection(
        group.issues.filter(props.selected).map((issue) => issue.id),
        group.issues.map((issue) => issue.id)
      ),
    })
    .on("click", props.onCheckGroup(group.key));

const shortDate = (day: string) => {
  const date = new Date(`${day}T00:00:00`);

  return Number.isNaN(date.getTime())
    ? day
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

/** Bars for a priority, like a signal meter; Urgent is a filled square. */
export const priorityIcon = <M>(h: Html.H<M>, issue: Issue) => {
  const value = priorityValue(issue);

  return h.span
    .class("priority-icon")
    .attrs({
      "data-priority": value,
      role: "img",
      "aria-label": priorityLabel(value),
    })
    .children(h.span, h.span, h.span);
};

const statusRing = <M>(h: Html.H<M>) =>
  h.span.class("status-icon").attr("aria-hidden", "true");

/**
 * A row's Status ring, which names the Status: a narrow column hides the
 * row's Status text, so the ring is all that says it.
 */
const namedStatusRing = <M>(h: Html.H<M>, issue: Issue) =>
  h.span
    .class("status-icon")
    .attrs({ role: "img", "aria-label": issue.status.name });

const dueChip = <M>(h: Html.H<M>, issue: Issue) =>
  Option.match(issue.dueOn, {
    onNone: () => null,
    onSome: (day) =>
      h.time.class("issue-due").attr("datetime", day).children(shortDate(day)),
  });

/**
 * A chip's short text, which a screen reader skips for the words beside it:
 * a plain span can't carry an accessible name.
 */
const shownAs = <M>(h: Html.H<M>, text: string) =>
  h.span.attr("aria-hidden", "true").children(text);

/**
 * Marks a Todo or In Progress Issue whose Status hasn't changed for 14 days
 * (ADR 0016). Its tooltip and a screen reader say since when.
 */
const staleChip = <M>(h: Html.H<M>, issue: Issue) =>
  Option.match(staleText(issue), {
    onNone: () => null,
    onSome: (text) =>
      h.span
        .class("issue-stale")
        .attr("title", text)
        .children(
          shownAs(h, "Stale"),
          h.span.class("visually-hidden").children(`Stale: ${text}`)
        ),
  });

/**
 * A chip's short text, which a screen reader skips for the words beside it:
 * a plain span can't carry an accessible name.
 */
const shownAs = <M>(h: Html.H<M>, text: string) =>
  h.span.attr("aria-hidden", "true").children(text);

/** Marks an Issue an open Issue blocks (ADR 0018). */
const blockedChip = <M>(h: Html.H<M>, issue: Issue) =>
  Option.match(blockedText(issue), {
    onNone: () => null,
    onSome: (text) =>
      h.span
        .class("issue-blocked")
        .attr("title", text)
        .children(
          shownAs(h, "Blocked"),
          h.span.class("visually-hidden").children(text)
        ),
  });

/** An Issue's sub-issue progress: "2/5" (ADR 0018). */
const subIssueChip = <M>(h: Html.H<M>, issue: Issue) =>
  Option.match(subIssueText(issue), {
    onNone: () => null,
    onSome: ({ short, long }) =>
      h.span
        .class("issue-sub-issues")
        .attrs({
          title: long,
          "data-done": issue.subIssues.pipe(
            Option.exists(({ closed, total }) => closed === total)
          )
            ? ""
            : undefined,
        })
        .children(
          shownAs(h, short),
          h.span.class("visually-hidden").children(long)
        ),
  });

/** Who owns an Issue, in a word or two. */
export const assigneeLabels: Record<Issue["assignee"], string> = {
  identity: "You",
  someone: "Someone else",
  nobody: "Unassigned",
};

const assigneeChip = <M>(
  h: Html.H<M>,
  props: IssueLayoutProps<M>,
  issue: Issue
) =>
  props.showAssignee
    ? h.span
        .class("issue-assignee")
        .attr("data-assignee", issue.assignee)
        .children(assigneeLabels[issue.assignee])
    : null;

/**
 * Marks an Issue someone else changed since the User last read it. The dot
 * itself is drawn by CSS from `data-unread`; this names it for a screen
 * reader.
 */
const unreadLabel = <M>(h: Html.H<M>, issue: Issue) => {
  if (!issue.unread) {
    return null;
  }

  return h.span
    .class("visually-hidden")
    .children(
      issue.changedByAgent ? "Unread, changed by an agent: " : "Unread: "
    );
};

/** Marks an Issue that is in today's Day Plan. */
const plannedChip = <M>(
  h: Html.H<M>,
  props: IssueLayoutProps<M>,
  issue: Issue
) =>
  props.planned(issue) ? h.span.class("issue-planned").children("Today") : null;

/** Says when a snoozed Issue comes back. */
const snoozedChip = <M>(
  h: Html.H<M>,
  props: IssueLayoutProps<M>,
  issue: Issue
) => {
  const label = props.snoozeLabel(issue);

  return label === null ? null : h.span.class("issue-snoozed").children(label);
};

const groupId = (group: IssueGroup) => `group-${group.key}`;

const groupTitle = <M>(
  h: Html.H<M>,
  group: IssueGroup,
  className: string,
  actions: View.Content<M> | null = null
) =>
  h.h2
    .class(className)
    .attrs({
      id: groupId(group),
      "data-category": group.category ?? undefined,
    })
    .children(
      group.category === null ? null : statusRing(h),
      h.span.class("group-label").children(group.label),
      h.span.class("count").children(String(group.issues.length)),
      actions
    );

const groupListId = (group: IssueGroup) => `group-${group.key}-issues`;

/**
 * A List group's title, which collapses the group or opens it again. A
 * collapsed group still counts its Issues. An open one has a checkbox for
 * all of its Issues; a collapsed one has none, since its Issues are out of
 * reach.
 */
const collapsibleTitle = <M>(
  h: Html.H<M>,
  props: IssueLayoutProps<M>,
  group: IssueGroup,
  collapsed: boolean
) =>
  h.h2
    .class("issue-group-title")
    .attr("data-category", group.category ?? undefined)
    .children(
      h.button
        .class("group-toggle")
        .attrs({
          id: groupId(group),
          type: "button",
          "aria-expanded": `${!collapsed}`,
          "aria-controls": collapsed ? undefined : groupListId(group),
        })
        .on("click", props.onToggleGroup(group.key))
        .children(
          collapsed || group.issues.length === 0
            ? h.span.class("issue-check").attr("aria-hidden", "true")
            : groupCheckbox(h, props, group),
          h.span.class("group-chevron").attr("aria-hidden", "true"),
          group.category === null ? null : statusRing(h),
          h.span.class("group-label").children(group.label),
          h.span.class("count").children(String(group.issues.length))
        )
    );

/** The Issues of a group this render draws, and the button for the rest. */
const page = <M>(props: IssueLayoutProps<M>, group: IssueGroup) => {
  const focusedIndex = group.issues.findIndex(
    (issue) => issue.id === props.focused
  );

  const count = shownCount(
    group.issues.length,
    props.pages[group.key] ?? 1,
    focusedIndex
  );

  return {
    shown: group.issues.slice(0, count),
    hidden: group.issues.length - count,
  };
};

const showMore = <M>(
  h: Html.H<M>,
  props: IssueLayoutProps<M>,
  group: IssueGroup,
  hidden: number
) =>
  hidden <= 0
    ? null
    : h.button
        .key("more")
        .class("show-more")
        .attr("type", "button")
        .on("click", props.onShowMore(group.key))
        .children(
          `Show ${Math.min(hidden, PAGE_SIZE)} more`,
          hidden > PAGE_SIZE
            ? h.span.class("count").children(`${hidden} hidden`)
            : null
        );

/** A List group's rows, one per Issue. */
const issueList = <M>(
  h: Html.H<M>,
  props: IssueLayoutProps<M>,
  group: IssueGroup,
  shown: readonly Issue[],
  showStatus: boolean
) =>
  h.div
    .class("issue-list")
    .attrs({
      id: groupListId(group),
      role: "listbox",
      "aria-label": group.label,
      "aria-multiselectable": "true",
    })
    .children(
      shown.map((issue) => {
        const titleId = `${issueRowId(issue.id)}-title`;

        const hover = hoverable(props, {
          anchor: titleId,
          issueId: issue.id,
          side: "bottom",
        });

        const row = props
          .menuTrigger(
            h.div
              .key(issue.id)
              .class("issue-row")
              .attrs({
                id: issueRowId(issue.id),
                role: "option",
                // Keys move DOM focus between rows, so rows stay out of the
                // Tab order.
                tabindex: "-1",
                "aria-selected": `${props.selected(issue)}`,
                "data-focused": `${issue.id === props.focused}`,
                "data-category": issue.status.category,
                "data-unread": issue.unread ? "" : undefined,
                "data-agent": issue.changedByAgent ? "" : undefined,
              })
          )
          .on("click", (event) => props.onClick(issue.id, rowClick(event)))
          .on("pointerenter", hover.enter)
          .on("pointerleave", hover.leave)
          .on("pointerdown", hover.leave)
          .children(
            checkbox(h, props, issue),
            priorityIcon(h, issue),
            namedStatusRing(h, issue),
            h.span.class("issue-key").children(issue.key),
            h.span
              .class("issue-title")
              .attr("id", titleId)
              .children(unreadLabel(h, issue), issue.title),
            h.span
              .class("issue-meta")
              .children(
                plannedChip(h, props, issue),
                snoozedChip(h, props, issue),
                blockedChip(h, issue),
                subIssueChip(h, issue),
                staleChip(h, issue),
                assigneeChip(h, props, issue),
                dueChip(h, issue),
                showStatus
                  ? h.span.class("issue-status").children(issue.status.name)
                  : null,
                h.span
                  .class("issue-connection")
                  .children(props.connectionLabel(issue))
              )
          );

        return issue.id === props.focused ? row.ref(FocusedIssue) : row;
      })
    );

/**
 * The List layout: a section per group, a row per Issue. The Status column
 * hides when grouping by Status already names it.
 */
export const IssueListView = <M>(h: Html.H<M>, props: IssueLayoutProps<M>) => {
  const showStatus = props.grouping !== "status";

  return props.groups.map((group) => {
    const collapsed = props.collapsed.includes(group.key);
    const { shown, hidden } = page(props, group);

    const section = h.section
      .key(group.key)
      .class("issue-group")
      .attrs({
        "aria-labelledby": groupId(group),
        "data-selecting": `${props.selecting}`,
      });

    if (props.grouping === "none") {
      return section.children(
        group.titled === true
          ? groupTitle(
              h,
              group,
              "issue-group-title group-title-plain",
              props.groupActions?.(group) ?? null
            )
          : null,
        issueList(h, props, group, shown, showStatus),
        showMore(h, props, group, hidden)
      );
    }

    return section
      .attr("data-collapsed", collapsed ? "" : undefined)
      .children(
        collapsibleTitle(h, props, group, collapsed),
        collapsed ? null : issueList(h, props, group, shown, showStatus),
        collapsed ? null : showMore(h, props, group, hidden)
      );
  });
};

/**
 * The Board layout: a column per group, a card per Issue. Columns scroll
 * sideways; `h`/`l` move between them.
 */
export const IssueBoardView = <M>(h: Html.H<M>, props: IssueLayoutProps<M>) =>
  h.div
    .class("board")
    .attr("role", "group")
    .attr("aria-label", "Board")
    .children(
      props.groups.map((group) => {
        const { shown, hidden } = page(props, group);

        return h.section
          .key(group.key)
          .class("board-column")
          .attr("aria-labelledby", groupId(group))
          .children(
            groupTitle(h, group, "board-column-title"),
            h.div
              .class("board-cards")
              .attrs({
                role: "listbox",
                "aria-label": group.label,
                "aria-multiselectable": "true",
              })
              .children(
                shown.length === 0
                  ? h.div
                      .key("empty")
                      .class("board-empty")
                      .attr("role", "presentation")
                      .children("No Issues")
                  : shown.map((issue) => {
                      const hover = hoverable(props, {
                        anchor: issueRowId(issue.id),
                        issueId: issue.id,
                        side: "right",
                      });

                      const card = props
                        .menuTrigger(
                          h.div
                            .key(issue.id)
                            .class("board-card")
                            .attrs({
                              id: issueRowId(issue.id),
                              role: "option",
                              tabindex: "-1",
                              "aria-selected": `${props.selected(issue)}`,
                              "data-focused": `${issue.id === props.focused}`,
                              "data-category": issue.status.category,
                              "data-unread": issue.unread ? "" : undefined,
                              "data-agent": issue.changedByAgent
                                ? ""
                                : undefined,
                            })
                        )
                        .on("click", (event) =>
                          props.onClick(issue.id, rowClick(event))
                        )
                        .on("pointerenter", hover.enter)
                        .on("pointerleave", hover.leave)
                        .on("pointerdown", hover.leave)
                        .children(
                          h.div
                            .class("board-card-top")
                            .children(
                              h.span.class("issue-key").children(issue.key),
                              priorityIcon(h, issue)
                            ),
                          h.p
                            .class("board-card-title")
                            .children(unreadLabel(h, issue), issue.title),
                          h.div
                            .class("board-card-meta")
                            .children(
                              h.span
                                .class("board-card-status")
                                .children(statusRing(h), issue.status.name),
                              plannedChip(h, props, issue),
                              snoozedChip(h, props, issue),
                              blockedChip(h, issue),
                              subIssueChip(h, issue),
                              staleChip(h, issue),
                              assigneeChip(h, props, issue),
                              dueChip(h, issue),
                              h.span
                                .class("issue-connection")
                                .children(props.connectionLabel(issue))
                            )
                        );

                      return issue.id === props.focused
                        ? card.ref(FocusedIssue)
                        : card;
                    })
              ),
            showMore(h, props, group, hidden)
          );
      })
    );
