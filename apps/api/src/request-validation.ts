import { InvalidRequest, RequestValidation } from "@padukan/api";
import { Effect } from "effect";
import { HttpApiMiddleware } from "effect/http-api";

// Turns a request that fails the contract's schemas into a 400 with a body
// that says which part was wrong. Response encoding failures are server bugs
// and keep their default handling.
export const layer = HttpApiMiddleware.layerSchemaErrorTransform(
  RequestValidation,
  (schemaError) =>
    schemaError.kind === "Body" || schemaError.kind === "ResponseHeaders"
      ? Effect.fail(schemaError)
      : Effect.fail(
          new InvalidRequest({
            part: schemaError.kind,
            message: schemaError.cause.message,
          })
        )
);
