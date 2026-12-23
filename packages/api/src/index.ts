import { HttpApi } from "effect/http-api";

import { AccessTokensApiGroup } from "./access-tokens";
import { AuthApiGroup } from "./auth";
import { ConnectionsApiGroup } from "./connections";
import { DayPlansApiGroup } from "./day-plans";
import { IssuesApiGroup } from "./issues";
import { NotificationsApiGroup } from "./notifications";
import { RequestValidation } from "./request-validation";
import { SavedViewsApiGroup } from "./saved-views";
import { SystemApiGroup } from "./system";

export * from "./access-tokens";

export * from "./auth";

export * from "./connections";

export * from "./day-plans";

export * from "./issues";

export * from "./notifications";

export * from "./request-validation";

export * from "./saved-views";

export * from "./system";

export class Api extends HttpApi.make("Api")
  .add(SystemApiGroup)
  .add(AuthApiGroup)
  .add(ConnectionsApiGroup)
  .add(IssuesApiGroup)
  .add(DayPlansApiGroup)
  .add(AccessTokensApiGroup)
  .add(SavedViewsApiGroup)
  .add(NotificationsApiGroup)
  .middleware(RequestValidation) {}
