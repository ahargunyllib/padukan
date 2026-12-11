import type { Issue, IssueId } from "@padukan/domain";
import { Option } from "effect";
import { Html } from "effect/ui/html";

import type { Grouping, IssueGroup } from "#domain/issue-view";
import {
  PAGE_SIZE,
  priorityLabel,
  priorityValue,
  shownCount,
} from "#domain/issue-view";

/** The focused row or card, which focus scrolls to. */
export const FocusedIssue = Html.ref("FocusedIssue", "li");

/** What both layouts draw, and the messages a click sends. */
export interface IssueLayoutProps<M> {
  readonly groups: readonly IssueGroup[];
  readonly grouping: Grouping;
  readonly focused: IssueId | null;
  /** Whether to say who owns each Issue, for a View that mixes owners. */
  readonly showAssignee: boolean;
  /** Whether an Issue is in today's Day Plan, which its row marks. */
  readonly planned: (issue: Issue) => boolean;
  /** Pages shown per group key. A group not listed shows one page. */
  readonly pages: Readonly<Record<string, number>>;
  /** Names a Connection, such as "Work · Linear". */
  readonly connectionLabel: (issue: Issue) => string;
  readonly onClick: (id: IssueId) => M;
  readonly onShowMore: (group: string) => M;
}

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
      title: priorityLabel(value),
    })
    .children(h.span, h.span, h.span);
};

const statusRing = <M>(h: Html.H<M>) =>
  h.span.class("status-icon").attr("aria-hidden", "true");

const dueChip = <M>(h: Html.H<M>, issue: Issue) =>
  Option.match(issue.dueOn, {
    onNone: () => null,
    onSome: (day) =>
      h.time
        .class("issue-due")
        .attrs({ datetime: day, title: `Due ${day}` })
        .children(shortDate(day)),
  });

const assigneeLabels: Record<Issue["assignee"], string> = {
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
        .attrs({ "data-assignee": issue.assignee, title: "Assignee" })
        .children(assigneeLabels[issue.assignee])
    : null;

/** Marks an Issue that is in today's Day Plan. */
const plannedChip = <M>(
  h: Html.H<M>,
  props: IssueLayoutProps<M>,
  issue: Issue
) =>
  props.planned(issue)
    ? h.span
        .class("issue-planned")
        .attr("title", "In today's Day Plan")
        .children("Today")
    : null;

const groupId = (group: IssueGroup) => `group-${group.key}`;

const groupTitle = <M>(h: Html.H<M>, group: IssueGroup, className: string) =>
  h.h2
    .class(className)
    .attrs({
      id: groupId(group),
      "data-category": group.category ?? undefined,
    })
    .children(
      group.category === null ? null : statusRing(h),
      h.span.class("group-label").children(group.label),
      h.span.class("count").children(String(group.issues.length))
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

/**
 * The List layout: a section per group, a row per Issue. The Status column
 * hides when grouping by Status already names it.
 */
export const IssueListView = <M>(h: Html.H<M>, props: IssueLayoutProps<M>) => {
  const showStatus = props.grouping !== "status";

  return props.groups.map((group) => {
    const { shown, hidden } = page(props, group);

    return h.section
      .key(group.key)
      .class("issue-group")
      .attr("aria-labelledby", groupId(group))
      .children(
        props.grouping === "none"
          ? null
          : groupTitle(h, group, "issue-group-title"),
        h.ul
          .class("issue-list")
          .attrs({ role: "listbox", "aria-label": group.label })
          .children(
            shown.map((issue) => {
              const row = h.li
                .key(issue.id)
                .class("issue-row")
                .attrs({
                  role: "option",
                  "aria-selected": `${issue.id === props.focused}`,
                  "data-category": issue.status.category,
                })
                .on("click", props.onClick(issue.id))
                .children(
                  priorityIcon(h, issue),
                  statusRing(h),
                  h.span.class("issue-key").children(issue.key),
                  h.span.class("issue-title").children(issue.title),
                  h.span
                    .class("issue-meta")
                    .children(
                      plannedChip(h, props, issue),
                      assigneeChip(h, props, issue),
                      dueChip(h, issue),
                      showStatus
                        ? h.span
                            .class("issue-status")
                            .children(issue.status.name)
                        : null,
                      h.span
                        .class("issue-connection")
                        .children(props.connectionLabel(issue))
                    )
                );

              return issue.id === props.focused ? row.ref(FocusedIssue) : row;
            })
          ),
        showMore(h, props, group, hidden)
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
            h.ul
              .class("board-cards")
              .attrs({ role: "listbox", "aria-label": group.label })
              .children(
                shown.length === 0
                  ? h.li
                      .key("empty")
                      .class("board-empty")
                      .attr("role", "presentation")
                      .children("No Issues")
                  : shown.map((issue) => {
                      const card = h.li
                        .key(issue.id)
                        .class("board-card")
                        .attrs({
                          role: "option",
                          "aria-selected": `${issue.id === props.focused}`,
                          "data-category": issue.status.category,
                        })
                        .on("click", props.onClick(issue.id))
                        .children(
                          h.div
                            .class("board-card-top")
                            .children(
                              h.span.class("issue-key").children(issue.key),
                              priorityIcon(h, issue)
                            ),
                          h.p.class("board-card-title").children(issue.title),
                          h.div
                            .class("board-card-meta")
                            .children(
                              h.span
                                .class("board-card-status")
                                .children(statusRing(h), issue.status.name),
                              plannedChip(h, props, issue),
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
