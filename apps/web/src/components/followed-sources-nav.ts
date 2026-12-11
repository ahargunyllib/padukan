import { SourceId } from "@padukan/domain";
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { ListSources } from "#api/queries/list-sources";
import { AppRoute } from "#routes";

/**
 * The sidebar's list of Followed Sources, each a link to its Source View.
 * It draws nothing until a Source is followed.
 */
export const FollowedSourcesNavNoDeps = Html.component({
  name: "FollowedSourcesNav",
  props: Schema.Struct({ current: Schema.NullOr(SourceId) }),
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
  queries: { sources: { query: ListSources, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const followed = AsyncResult.isSuccess(h.queries.sources)
      ? h.queries.sources.value.filter((source) => source.followed)
      : [];

    return h.div.class("sidebar-sources").children(
      followed.length === 0
        ? null
        : h.nav
            .class("views")
            .attr("aria-labelledby", "followed-sources-title")
            .children(
              h.h2
                .class("views-title")
                .attr("id", "followed-sources-title")
                .children("Followed Sources"),
              followed.map((source) =>
                h.a
                  .key(source.id)
                  .class("view-link")
                  .attrs({
                    href: AppRoute.Source.href({ params: { id: source.id } }),
                    "aria-current":
                      source.id === h.props.current ? "page" : undefined,
                  })
                  .children(
                    h.span.attr("title", source.name).children(source.name)
                  )
              )
            )
    );
  },
});

export const FollowedSourcesNav = FollowedSourcesNavNoDeps.pipe(
  Component.provide(ListSources.layer)
);
