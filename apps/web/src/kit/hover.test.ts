import { describe, expect, it } from "vite-plus/test";

import type { Hint, Hover } from "./hover.ts";
import {
  hint,
  hoverCooled,
  hoverElapsed,
  hoverEntered,
  hoverLeft,
  noHover,
} from "./hover.ts";

const list = hint("hint-list", "Show as List", ["v"]);
const board = hint("hint-board", "Show as Board", ["v"]);
const tooltip = { instantWhenWarm: true };
const preview = { instantWhenWarm: false };

describe("a hover", () => {
  it("waits out the delay before it shows", () => {
    const waiting = hoverEntered<Hint>(noHover, list, tooltip);

    expect(waiting).toStrictEqual({ pending: list, shown: null, warm: false });
    // It waited, so it isn't warm: it fades in.
    expect(hoverElapsed(waiting)).toStrictEqual({
      pending: null,
      shown: list,
      warm: false,
    });
  });

  it("hides when the pointer leaves, and stays warm for a moment", () => {
    const shown: Hover<Hint> = { pending: null, shown: list, warm: false };
    const gone = hoverLeft(shown, list.anchor);

    expect(gone).toStrictEqual({ pending: null, shown: null, warm: true });
    expect(hoverCooled(gone)).toStrictEqual(noHover);
  });

  it("shows the next tooltip at once while warm", () => {
    const warm: Hover<Hint> = { pending: null, shown: null, warm: true };

    expect(hoverEntered(warm, board, tooltip)).toStrictEqual({
      pending: null,
      shown: board,
      warm: true,
    });
  });

  it("fades in a preview that waited, even while warm", () => {
    const warm: Hover<Hint> = { pending: null, shown: null, warm: true };
    const waiting = hoverEntered(warm, board, preview);

    expect(hoverElapsed(waiting)).toStrictEqual({
      pending: null,
      shown: board,
      warm: false,
    });
  });

  it("makes a preview wait again, even while warm", () => {
    const warm: Hover<Hint> = { pending: null, shown: null, warm: true };

    expect(hoverEntered(warm, board, preview).pending).toBe(board);
  });

  it("ignores a leave from an element it isn't showing", () => {
    const shown: Hover<Hint> = { pending: null, shown: list, warm: true };

    expect(hoverLeft(shown, board.anchor)).toBe(shown);
  });
});
