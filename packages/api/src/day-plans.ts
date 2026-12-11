import {
  DayPlan,
  IssueNotFound,
  PlanDate,
  PlanIssueIds,
} from "@padukan/domain";
import { Schema } from "effect";
import * as HttpApiEndpoint from "effect/http-api/HttpApiEndpoint";
import * as HttpApiGroup from "effect/http-api/HttpApiGroup";

import { RequireAuth } from "./auth";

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
  ) {}
