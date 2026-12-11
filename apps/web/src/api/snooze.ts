import { Api } from "@padukan/api";
import type { Issue, Snooze } from "@padukan/domain";
import { Option } from "effect";
import { UiHttpApi } from "effect/ui";

import { ApiClient } from "./api-client.ts";
import { GetDayPlan } from "./queries/get-day-plan.ts";
import { ListIssues } from "./queries/list-issues.ts";

/** Gives the Issues among `ids` this Snooze, or none, in every cached list. */
const snoozePatches = (
  ids: ReadonlySet<string>,
  snooze: Option.Option<Snooze>
) => {
  const snoozed = (issue: Issue) =>
    ids.has(issue.id) ? { ...issue, snooze } : issue;

  return [
    ListIssues.patchAll((issues) => issues.map(snoozed)),
    GetDayPlan.patchAll((plan) => ({
      ...plan,
      issues: plan.issues.map(snoozed),
      leftover: Option.map(plan.leftover, (leftover) => ({
        ...leftover,
        issues: leftover.issues.map(snoozed),
      })),
    })),
  ];
};

/**
 * Snoozes Issues, or with no Snooze brings them back: `b` (ADR 0013). The
 * rows leave or join their Views at once; if the Worker refuses, the patch
 * drops and they come back. Nothing reaches the Provider.
 */
export class SnoozeIssues extends UiHttpApi.CommandService<SnoozeIssues>()(
  "web/api/SnoozeIssues",
  {
    api: Api,
    client: ApiClient,
    group: "issues",
    endpoint: "snooze",
    invalidates: () => [ListIssues, GetDayPlan],
    optimistic: ({ payload }) =>
      snoozePatches(new Set(payload.issueIds), payload.snooze),
  }
) {}

/**
 * Remind me, `⇧B`: adds the Issues to a date's Day Plan and snoozes them
 * until it starts. They leave their Views at once.
 */
export class RemindMe extends UiHttpApi.CommandService<RemindMe>()(
  "web/api/RemindMe",
  {
    api: Api,
    client: ApiClient,
    group: "dayPlans",
    endpoint: "remind",
    invalidates: () => [ListIssues, GetDayPlan],
    optimistic: ({ payload }) =>
      snoozePatches(
        new Set(payload.issueIds),
        Option.some({ until: Option.some(payload.until) })
      ),
  }
) {}
