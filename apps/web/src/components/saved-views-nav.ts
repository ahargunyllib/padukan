import { SavedViewId } from "@padukan/domain";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { ListSavedViews } from "#api/queries/list-saved-views";
import { DeleteSavedView } from "#api/saved-views";
import { isCurrentSavedView, savedViewHref } from "#domain/saved-view";
import { IssuesRoute } from "#routes";

const SavedViewsNavMessage = UiSchema.TaggedEnum({
  ClickedView: {},
  ClickedDelete: { id: SavedViewId },
  Deleted: {},
  FailedDelete: {},
});

const Message = SavedViewsNavMessage;

export const SavedViewsNavEvents = UiSchema.TaggedEnum({
  /** A Saved View's link was followed, so a drawer holding it can close. */
  Picked: {},
});

/**
 * The sidebar's Saved Views, each a link to its View with its Filter and
 * search, and a button that deletes it. It draws nothing until a View is
 * saved.
 */
export const SavedViewsNavNoDeps = Html.component({
  name: "SavedViewsNav",
  props: Schema.Struct({ current: Schema.NullOr(IssuesRoute) }),
  model: Schema.Struct({ failed: Schema.Boolean }),
  message: SavedViewsNavMessage,
  events: SavedViewsNavEvents,
  queries: { views: { query: ListSavedViews, args: () => ({}) } },
}).make({
  init: () => ({ failed: false }),
  update: {
    ClickedView: ($) => $.emit(SavedViewsNavEvents.Picked()),
    ClickedDelete: ($, { id }) =>
      $.evolve({ failed: false }).run(
        DeleteSavedView.make({ params: { id } }).pipe(
          Command.match({
            onSuccess: () => Message.Deleted(),
            onFailure: () => Message.FailedDelete(),
          })
        )
      ),
    Deleted: ($) => $.model,
    // The patch has dropped, so the Saved View is back.
    FailedDelete: ($) => $.evolve({ failed: true }),
  },
  view: (h, model) => {
    const views = AsyncResult.isSuccess(h.queries.views)
      ? h.queries.views.value
      : [];

    return h.div.class("sidebar-sources").children(
      views.length === 0
        ? null
        : h.nav
            .class("views")
            .attr("aria-labelledby", "saved-views-title")
            .children(
              h.h2
                .class("views-title")
                .attr("id", "saved-views-title")
                .children("Saved Views"),
              views.map((view) =>
                h.div
                  .key(view.id)
                  .class("saved-view")
                  .children(
                    h.a
                      .class("view-link")
                      .attrs({
                        href: savedViewHref(view),
                        "aria-current": isCurrentSavedView(
                          view,
                          h.props.current
                        )
                          ? "page"
                          : undefined,
                      })
                      .on("click", Message.ClickedView())
                      .children(
                        h.span.attr("title", view.name).children(view.name)
                      ),
                    h.button
                      .class("saved-view-delete")
                      .attrs({
                        type: "button",
                        "aria-label": `Delete Saved View ${view.name}`,
                        title: "Delete",
                      })
                      .on("click", Message.ClickedDelete({ id: view.id }))
                  )
              ),
              model.failed
                ? h.p
                    .class("sync-status")
                    .attr("role", "status")
                    .children("Couldn’t delete it. Try again.")
                : null
            )
    );
  },
});

export const SavedViewsNav = SavedViewsNavNoDeps.pipe(
  Component.provide(ListSavedViews.layer),
  Component.provide(DeleteSavedView.layer)
);
