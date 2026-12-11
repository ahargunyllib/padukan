import type { SavedView } from "@padukan/domain";
import { SavedViewId, SavedViewName, SourceId } from "@padukan/domain";
import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { AppRoute } from "#routes";

import { isCurrentSavedView, savedViewHref, viewToSave } from "./saved-view.ts";

const source = SourceId.make("00000000-0000-4000-8000-000000000201");

const inSource = AppRoute.Source({
  params: { id: source },
  search: { status: ["In Review"], priority: ["urgent", "high"] },
});

describe(viewToSave, () => {
  it("keeps a Source View's Source, Filter and search", () => {
    const saving = viewToSave(inSource, " login ");

    expect(saving?.base).toBe("source");
    expect(saving?.filters.priority).toStrictEqual(["urgent", "high"]);
    expect(saving?.search).toBe("login");
    expect(Option.getOrNull(saving?.sourceId ?? Option.none())).toBe(source);
  });

  it("saves nothing in Today, Snoozed or Needs reply", () => {
    expect(
      viewToSave(AppRoute.Today({ params: {}, search: {} }), "")
    ).toBeNull();
    expect(
      viewToSave(AppRoute.Snoozed({ params: {}, search: {} }), "")
    ).toBeNull();
  });
});

describe(savedViewHref, () => {
  it("opens the View it saved, which is then the current one", () => {
    const saving = viewToSave(inSource, "login");

    if (saving === null) {
      throw new Error("A Source View can be saved");
    }

    const saved: SavedView = {
      ...saving,
      id: SavedViewId.make("00000000-0000-4000-8000-000000000301"),
      name: SavedViewName.make("Review"),
    };

    const href = savedViewHref(saved);

    expect(href).toMatch(/^\/sources\/00000000-0000-4000-8000-000000000201\?/u);
    expect(href).toContain("q=login");
    expect(
      isCurrentSavedView(saved, {
        ...inSource,
        search: { ...inSource.search, q: "login" },
      })
    ).toBeTruthy();
    expect(isCurrentSavedView(saved, inSource)).toBeFalsy();
  });
});
