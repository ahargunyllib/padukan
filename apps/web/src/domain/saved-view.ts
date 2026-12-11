import type { SaveViewPayload } from "@padukan/api";
import type { SavedView, SavedViewFilters, Source } from "@padukan/domain";
import { Option } from "effect";

import type { IssuesRoute } from "#routes";
import { AppRoute } from "#routes";

/** The URL search of a Saved View's Filter and search: empty ones left out. */
const searchOf = (view: Pick<SavedView, "filters" | "search">) => {
  const values = (field: keyof SavedViewFilters) =>
    view.filters[field].length === 0 ? undefined : view.filters[field];

  return {
    q: view.search === "" ? undefined : view.search,
    read: values("read"),
    category: values("category"),
    status: values("status"),
    priority: values("priority"),
    connection: values("connection"),
    source: values("source"),
  };
};

/** Where a Saved View opens: its built-in View, with its Filter and search. */
export const savedViewRoute = (view: SavedView) => {
  const search = searchOf(view);

  if (view.base === "source" && Option.isSome(view.sourceId)) {
    return AppRoute.Source({ params: { id: view.sourceId.value }, search });
  }

  return view.base === "unassigned"
    ? AppRoute.Unassigned({ params: {}, search })
    : AppRoute.MyIssues({ params: {}, search });
};

/** A Saved View's link, which the sidebar draws and matches the URL with. */
export const savedViewHref = (view: SavedView): string =>
  AppRoute.print(savedViewRoute(view));

/** Whether the URL is this Saved View: its View, Filter and search. */
export const isCurrentSavedView = (
  view: SavedView,
  route: IssuesRoute | null
): boolean =>
  route !== null &&
  route._tag !== "Today" &&
  AppRoute.print(route) === savedViewHref(view);

/**
 * What saving this View keeps, or `null` in a View a Saved View can't
 * narrow: Today, Snoozed and Needs reply. `search` is what is typed in `/`.
 */
export const viewToSave = (
  route: IssuesRoute,
  search: string
): Omit<SaveViewPayload, "name"> | null => {
  if (
    route._tag !== "MyIssues" &&
    route._tag !== "Unassigned" &&
    route._tag !== "Source"
  ) {
    return null;
  }

  const filters: SavedViewFilters = {
    read: route.search.read ?? [],
    category: route.search.category ?? [],
    status: route.search.status ?? [],
    priority: route.search.priority ?? [],
    connection: route.search.connection ?? [],
    source: route.search.source ?? [],
  };

  const common = { filters, search: search.trim() };

  switch (route._tag) {
    case "MyIssues": {
      return { ...common, base: "mine", sourceId: Option.none() };
    }

    case "Unassigned": {
      return { ...common, base: "unassigned", sourceId: Option.none() };
    }

    case "Source": {
      return {
        ...common,
        base: "source",
        sourceId: Option.some(route.params.id),
      };
    }

    default: {
      return route satisfies never;
    }
  }
};

/** The built-in View a Saved View narrows, as the palette's hint names it. */
export const savedViewBaseLabel = (
  view: SavedView,
  sources: readonly Source[]
): string => {
  switch (view.base) {
    case "mine": {
      return "My Issues";
    }

    case "unassigned": {
      return "Unassigned";
    }

    case "source": {
      const source = sources.find(
        (candidate) => Option.getOrNull(view.sourceId) === candidate.id
      );

      return source?.name ?? "Source";
    }

    default: {
      return view.base satisfies never;
    }
  }
};
