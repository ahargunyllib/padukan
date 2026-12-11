import {
  DayPlan,
  DayPlanFull,
  IssueIdBatch,
  IssueNotFound,
  PlanDate,
  PlanIssueIds,
  Timestamp,
} from "@padukan/domain";
import { Schema } from "effect";
import * as HttpApiEndpoint from "effect/http-api/HttpApiEndpoint";
import * as HttpApiGroup from "effect/http-api/HttpApiGroup";

import { RequireAuth } from "./auth";

/**
 * Remind me (ADR 0013): adds the Issues to the end of the date's Day Plan
 * and snoozes them until `until`, the start of that date where the User is.
 */
export const RemindPayload = Schema.Struct({
  issueIds: IssueIdBatch,
  until: Timestamp,
});

export type RemindPayload = typeof RemindPayload.Type;

export class DayPlansApiGroup extends HttpApiGroup.make("dayPlans")
  .add(
    HttpApiEndpoint.get("get", "/api/day-plans/:date", {
      params: { date: PlanDate },
      success: DayPlan,
    }).middleware(RequireAuth)
  )
  .add(
    // The whole order at once: adding, removing, moving and carrying over
    // are all a new order. IssueNotFound if an Issue isn't the User's.
    HttpApiEndpoint.put("set", "/api/day-plans/:date", {
      params: { date: PlanDate },
      payload: Schema.Struct({ issueIds: PlanIssueIds }),
      success: DayPlan,
      error: IssueNotFound,
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.post("remind", "/api/day-plans/:date/remind", {
      params: { date: PlanDate },
      payload: RemindPayload,
      success: DayPlan,
      error: [IssueNotFound, DayPlanFull],
    }).middleware(RequireAuth)
  ) {}
