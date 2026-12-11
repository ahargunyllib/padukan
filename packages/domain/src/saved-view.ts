import { Schema } from "effect";

import { Uuidv4 } from "./common";
import { SourceId } from "./connection";

export const SavedViewId = Uuidv4.pipe(Schema.brand("SavedViewId"));

export type SavedViewId = typeof SavedViewId.Type;

/** What the User calls a Saved View, such as "Urgent at work". */
export const SavedViewName = Schema.Trimmed.pipe(
  Schema.check(Schema.isNonEmpty(), Schema.isMaxLength(40))
);

export type SavedViewName = typeof SavedViewName.Type;

/** The most Saved Views one User keeps. */
export const SAVED_VIEW_LIMIT = 30;

/** The built-in View a Saved View narrows: My Issues, Unassigned or a Source. */
export const SavedViewBase = Schema.Literals(["mine", "unassigned", "source"]);

export type SavedViewBase = typeof SavedViewBase.Type;

const FilterValues = Schema.Array(Schema.String).pipe(
  Schema.check(Schema.isMaxLength(50))
);

/** A Filter's values per field, as the View's URL holds them. */
export const SavedViewFilters = Schema.Struct({
  read: FilterValues,
  category: FilterValues,
  status: FilterValues,
  priority: FilterValues,
  connection: FilterValues,
  source: FilterValues,
});

export type SavedViewFilters = typeof SavedViewFilters.Type;

/**
 * A built-in View with a Filter and a search, saved under a name. It is
 * Padukan's own data, kept per User. The Display stays per browser.
 * `sourceId` names the Source when `base` is "source".
 */
export const SavedView = Schema.Struct({
  id: SavedViewId,
  name: SavedViewName,
  base: SavedViewBase,
  sourceId: Schema.OptionFromNullOr(SourceId),
  filters: SavedViewFilters,
  search: Schema.String.pipe(Schema.check(Schema.isMaxLength(200))),
});

export type SavedView = typeof SavedView.Type;

export class SavedViewNotFound extends Schema.TaggedError<SavedViewNotFound>()(
  "SavedViewNotFound",
  {},
  { httpApiStatus: 404 }
) {}

/** The User already keeps the most Saved Views. */
export class SavedViewsFull extends Schema.TaggedError<SavedViewsFull>()(
  "SavedViewsFull",
  { limit: Schema.Int },
  { httpApiStatus: 409 }
) {
  override get message(): string {
    return `You can keep at most ${this.limit} Saved Views.`;
  }
}
