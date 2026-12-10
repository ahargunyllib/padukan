import { Schema } from "effect";
import { HttpStatus } from "effect/http";
import { HttpApiMiddleware } from "effect/http-api";

export class InvalidRequest extends Schema.TaggedError<InvalidRequest>()(
  "InvalidRequest",
  {
    part: Schema.Literals(["Params", "Headers", "Query", "Payload"]),
    message: Schema.String,
  },
  { httpApiStatus: HttpStatus.fromLiteral("BadRequest") }
) {}

export class RequestValidation extends HttpApiMiddleware.Service<RequestValidation>()(
  "api/RequestValidation",
  { error: InvalidRequest }
) {}
