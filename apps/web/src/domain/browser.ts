import { Effect, Schema } from "effect";
import { Command, Component } from "effect/ui";

/** Opens a Provider page in a new tab. */
export const OpenInNewTab = Command.make(
  "web/OpenInNewTab",
  { args: { url: Schema.String } },
  ({ url }) =>
    Effect.sync(() => {
      globalThis.open(url, "_blank", "noopener,noreferrer");

      return Component.noop;
    })
);
