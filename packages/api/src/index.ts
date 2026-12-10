import { HttpApi } from "effect/http-api";

import { AuthApiGroup } from "./auth";
import { ConnectionsApiGroup } from "./connections";
import { IssuesApiGroup } from "./issues";
import { RequestValidation } from "./request-validation";
import { SystemApiGroup } from "./system";

export * from "./auth";

export * from "./connections";

export * from "./issues";

export * from "./request-validation";

export * from "./system";

export class Api extends HttpApi.make("Api")
  .add(SystemApiGroup)
  .add(AuthApiGroup)
  .add(ConnectionsApiGroup)
  .add(IssuesApiGroup)
  .middleware(RequestValidation) {}
