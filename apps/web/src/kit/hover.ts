import { Schema, Stream } from "effect";
import { Mount, Subscription } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Positioning } from "effect/ui/kit";

import type { ModKey } from "#domain/shortcut";
import { Keycaps } from "#kit/keycaps";

/**
 * What a hover shows over one element: the element, by its `id`, a short
 * label and the keys that do the same thing.
 */
export const Hint = Schema.Struct({
  anchor: Schema.String,
  label: Schema.String,
  keys: Schema.Array(Schema.String),
  side: Schema.Literals(["top", "bottom", "right"]),
});

export type Hint = typeof Hint.Type;

/** A Hint above its element, the usual place for a tooltip. */
export const hint = (
  anchor: string,
  label: string,
  keys: readonly string[] = [],
  side: Hint["side"] = "top"
): Hint => ({ anchor, label, keys, side });

/**
 * Where the pointer rests. `pending` waits out the delay; `shown` is on
 * screen. `warm` stays true for a moment after one closes, so moving to
 * the next element shows its Hint at once, as a row of tooltips should.
 * While something shows, `warm` says it showed at once, so it skips its
 * fade in too.
 */
export const Hover = <A extends Schema.Top>(item: A) =>
  Schema.Struct({
    pending: Schema.NullOr(item),
    shown: Schema.NullOr(item),
    warm: Schema.Boolean,
  });

export interface Hover<A> {
  readonly pending: A | null;
  readonly shown: A | null;
  readonly warm: boolean;
}

export const noHover = { pending: null, shown: null, warm: false } as const;

interface Anchored {
  readonly anchor: string;
}

/** The pointer entered an element: wait, or show at once while warm. */
export const hoverEntered = <A extends Anchored>(
  hover: Hover<A>,
  item: A,
  options: { readonly instantWhenWarm: boolean }
): Hover<A> =>
  options.instantWhenWarm && (hover.warm || hover.shown !== null)
    ? { pending: null, shown: item, warm: true }
    : { pending: item, shown: null, warm: hover.warm };

/** The pointer left an element, or pressed it: hide what it showed. */
export const hoverLeft = <A extends Anchored>(
  hover: Hover<A>,
  anchor: string
): Hover<A> =>
  hover.pending?.anchor === anchor || hover.shown?.anchor === anchor
    ? { pending: null, shown: null, warm: hover.shown !== null }
    : hover;

/** The delay passed: show what waited. It fades in, since it waited. */
export const hoverElapsed = <A>(hover: Hover<A>): Hover<A> =>
  hover.pending === null
    ? hover
    : { pending: null, shown: hover.pending, warm: false };

/** The warm moment ended. */
export const hoverCooled = <A>(hover: Hover<A>): Hover<A> =>
  hover.shown === null && hover.pending === null
    ? { ...hover, warm: false }
    : hover;

/** How long the pointer rests before a tooltip shows. */
export const HINT_DELAY = "500 millis";

/** How long after a tooltip closes the next one still shows at once. */
const WARM_FOR = "400 millis";

const after = <M>(
  id: string,
  duration: Parameters<typeof Stream.tick>[0],
  message: M
) =>
  Subscription.make(
    id,
    Stream.tick(duration).pipe(
      Stream.drop(1),
      Stream.take(1),
      Stream.map(() => message)
    )
  );

/** The timers a Hover runs: the delay before showing, and the warm moment. */
export const hoverSubscriptions = <A extends Anchored, Elapsed, Cooled>(
  name: string,
  hover: Hover<A>,
  options: {
    readonly delay: Parameters<typeof Stream.tick>[0];
    readonly onElapsed: Elapsed;
    readonly onCooled: Cooled;
  }
) => [
  ...(hover.pending === null
    ? []
    : [
        after(
          `${name}-wait-${hover.pending.anchor}`,
          options.delay,
          options.onElapsed
        ),
      ]),
  ...(hover.warm && hover.shown === null && hover.pending === null
    ? [after(`${name}-warm`, WARM_FOR, options.onCooled)]
    : []),
];

/** The messages an element with a Hint sends as the pointer comes and goes. */
export interface HintEvents<M> {
  readonly enter: (item: Hint) => M;
  readonly leave: (anchor: string) => M;
}

/** What `withHint` needs of an element builder. */
interface Hoverable<M> {
  readonly attr: (name: "id", value: string) => this;
  readonly on: (
    event: "pointerenter" | "pointerleave" | "pointerdown",
    handler: (payload: Html.PointerPayload) => M | undefined
  ) => this;
}

/**
 * Makes an element show a Hint when a mouse or pen rests on it. A touch
 * shows nothing, since a tap already acts. Pressing it hides the Hint.
 */
export const withHint = <M, B extends Hoverable<M>>(
  element: B,
  item: Hint,
  on: HintEvents<M>
): B =>
  element
    .attr("id", item.anchor)
    .on("pointerenter", ({ pointerType }) =>
      pointerType === "touch" ? undefined : on.enter(item)
    )
    .on("pointerleave", () => on.leave(item.anchor))
    .on("pointerdown", () => on.leave(item.anchor));

/**
 * A popup in the top layer, placed against the element with `anchor` as its
 * `id` and kept there while it shows. It takes no pointer events, so it
 * never hides what is under it from the mouse. Chain its children.
 */
export const HoverPopup = <M>(
  h: Html.H<M>,
  options: {
    readonly anchor: string;
    readonly side: Hint["side"];
    readonly align?: "start" | "center";
    readonly className: string;
    readonly onPlaced: M;
    /** It showed at once, as the last one closed, so it skips its fade in. */
    readonly warm?: boolean | undefined;
  }
) => {
  const args = Positioning.trackArgs(
    { sideOffset: 6, align: options.align ?? "center" },
    { side: options.side, anchorSelector: `[id="${options.anchor}"]` }
  );

  return h.div
    .key(`hover-${options.anchor}`)
    .popover("manual", true)
    .class(options.className)
    .attrs({
      role: "tooltip",
      "data-side": options.side,
      "data-warm": options.warm === true ? "" : undefined,
      style: Positioning.positionerStyle(args.positionMethod),
    })
    .onMount(
      Positioning.TrackPosition(args).pipe(Mount.map(() => options.onPlaced))
    );
};

/**
 * A tooltip: the Hint's label and its keys. Pass the Hover's `warm` as
 * `warm`, so a tooltip that showed at once skips its fade in.
 */
export const HintPopup = <M>(
  h: Html.H<M>,
  shown: Hint | null,
  mod: ModKey,
  onPlaced: M,
  warm = false
) =>
  shown === null
    ? null
    : HoverPopup(h, {
        anchor: shown.anchor,
        side: shown.side,
        className: "hint",
        onPlaced,
        warm,
      }).children(
        h.span.children(shown.label),
        shown.keys.length === 0
          ? null
          : h.span.class("hint-keys").children(Keycaps(h, shown.keys, mod))
      );
