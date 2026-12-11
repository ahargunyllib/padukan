import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

/**
 * The layer under a modal overlay. A click or tap on the dimmed area sends
 * `onDismiss`, so touch can close what `Esc` closes. Leave it out for a
 * dialog holding typed text, which a stray tap shouldn't throw away.
 */
export const Backdrop = <M, R>(
  h: Html.H<M>,
  onDismiss: M | undefined,
  child: View.Content<M, R>
) =>
  h.div
    .class("overlay")
    .children(
      onDismiss === undefined
        ? null
        : h.div
            .class("overlay-scrim")
            .attr("aria-hidden", "true")
            .on("click", onDismiss),
      child
    );
