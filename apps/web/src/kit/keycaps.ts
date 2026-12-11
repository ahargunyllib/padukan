import type { Html } from "effect/ui/html";

import type { ModKey } from "#domain/shortcut";
import { formatKeys, keyLabel } from "#domain/shortcut";

/**
 * Draws a shortcut as keycaps. A chord with `mod` is one cap (`⌘K`); a
 * sequence such as `g i` is one cap per key, and `/` between keys means "or".
 */
export const Keycaps = <M>(
  h: Html.H<M>,
  keys: readonly string[],
  mod: ModKey
) =>
  keys.includes("mod")
    ? [h.kbd.children(formatKeys(keys, mod))]
    : keys.map((key) =>
        key === "/"
          ? h.span.class("muted").children("/")
          : h.kbd.children(keyLabel(key, mod))
      );
