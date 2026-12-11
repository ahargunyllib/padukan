import type { Source } from "@padukan/domain";
import { ConnectionId, SourceId } from "@padukan/domain";
import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { chosenSource } from "./create-issue-dialog.ts";

const connectionId = ConnectionId.make("00000000-0000-4000-8000-000000000001");

const source = (n: number, name: string): Source => ({
  id: SourceId.make(`00000000-0000-4000-8000-00000000020${n}`),
  connectionId,
  name,
  key: Option.none(),
  followed: false,
});

const sources = [source(1, "Engineering"), source(2, "Operations")];

describe(chosenSource, () => {
  it("starts on the Source used last", () => {
    expect(chosenSource(sources, null, sources[1].id)).toBe(sources[1]);
  });

  it("prefers the Source picked in the form", () => {
    expect(chosenSource(sources, sources[0].id, sources[1].id)).toBe(
      sources[0]
    );
  });

  it("falls back to the first Source", () => {
    expect(chosenSource(sources, null, "gone")).toBe(sources[0]);
  });
});
