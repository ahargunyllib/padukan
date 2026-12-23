import { Api } from "@padukan/api";
import * as Effect from "effect/Effect";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import * as Layer from "effect/Layer";

import * as AccessTokensHandler from "./modules/access-tokens/http/handler";
import * as AuthHandler from "./modules/auth/http/handler";
import * as RequireAuth from "./modules/auth/http/require-auth";
import * as ConnectionsHandler from "./modules/connections/http/handler";
import * as DayPlansHandler from "./modules/day-plans/http/handler";
import * as IssuesHandler from "./modules/issues/http/handler";
import * as NotificationsHandler from "./modules/notifications/http/handler";
import * as SavedViewsHandler from "./modules/saved-views/http/handler";
import * as RequestValidation from "./request-validation";

const SystemApiGroupHandlers = HttpApiBuilder.group(Api, "system", (handlers) =>
  handlers.handleAll({
    health: Effect.fn("SystemApiHandlers.health")(() => Effect.void),
  })
);

export const layer = HttpApiBuilder.layer(Api).pipe(
  Layer.provide([
    SystemApiGroupHandlers,
    AuthHandler.layer,
    ConnectionsHandler.layer,
    IssuesHandler.layer,
    DayPlansHandler.layer,
    AccessTokensHandler.layer,
    SavedViewsHandler.layer,
    NotificationsHandler.layer,
  ]),
  Layer.provide([RequireAuth.layer, RequestValidation.layer])
);
