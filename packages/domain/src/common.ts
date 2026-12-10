import { RegExp, Schema } from "effect";

export const Email = Schema.NonEmptyString.pipe(
  Schema.check(
    Schema.isPattern(
      new RegExp.RegExp("^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$")
    )
  ),
  Schema.brand("Email")
);

export type Email = typeof Email.Type;

export const Uuidv4 = Schema.NonEmptyString.pipe(
  Schema.check(
    Schema.isPattern(
      new RegExp.RegExp(
        "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"
      )
    )
  ),
  Schema.brand("Uuidv4")
);

export type Uuidv4 = typeof Uuidv4.Type;

export const Timestamp = Schema.DateTimeUtcFromString;

export type Timestamp = typeof Timestamp.Type;

export class PersistenceError extends Schema.TaggedError<PersistenceError>()(
  "PersistenceError",
  {
    op: Schema.String,
    cause: Schema.Defect(),
  }
) {
  override get message(): string {
    return `Persistence failure in ${this.op}`;
  }
}
