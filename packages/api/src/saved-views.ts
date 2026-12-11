import {
  SavedView,
  SavedViewBase,
  SavedViewFilters,
  SavedViewId,
  SavedViewName,
  SavedViewNotFound,
  SavedViewsFull,
  SourceId,
  SourceNotFound,
} from "@padukan/domain";
import { Schema } from "effect";
import * as HttpApiEndpoint from "effect/http-api/HttpApiEndpoint";
import * as HttpApiGroup from "effect/http-api/HttpApiGroup";
import * as HttpApiSchema from "effect/http-api/HttpApiSchema";

import { RequireAuth } from "./auth";

/** A View to save: everything a Saved View holds but its id. */
export const SaveViewPayload = Schema.Struct({
  name: SavedViewName,
  base: SavedViewBase,
  sourceId: Schema.OptionFromNullOr(SourceId),
  filters: SavedViewFilters,
  search: SavedView.fields.search,
});

export type SaveViewPayload = typeof SaveViewPayload.Type;

/** The User's Saved Views (ADR 0015), which the sidebar and palette list. */
export class SavedViewsApiGroup extends HttpApiGroup.make("savedViews")
  .add(
    HttpApiEndpoint.get("list", "/api/saved-views", {
      success: Schema.Array(SavedView),
    }).middleware(RequireAuth)
  )
  .add(
    // SourceNotFound when a Source View's Source isn't the User's.
    HttpApiEndpoint.post("create", "/api/saved-views", {
      payload: SaveViewPayload,
      success: SavedView,
      error: [SourceNotFound, SavedViewsFull],
    }).middleware(RequireAuth)
  )
  .add(
    HttpApiEndpoint.delete("delete", "/api/saved-views/:id", {
      params: { id: SavedViewId },
      success: HttpApiSchema.NoContent,
      error: SavedViewNotFound,
    }).middleware(RequireAuth)
  ) {}
