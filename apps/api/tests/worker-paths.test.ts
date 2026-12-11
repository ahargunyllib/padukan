import { Api } from "@padukan/api";
import { HttpApi } from "effect/http-api";
import { describe, expect, it } from "vite-plus/test";

import { workerPaths } from "../src/worker-paths.ts";

/**
 * Whether a `runWorkerFirst` pattern covers an endpoint path, where `*`
 * matches anything. The patterns hold no other regex characters.
 */
const covers = (pattern: string, path: string) =>
  new RegExp(`^${pattern.replaceAll("*", ".*")}$`, "u").test(path);

describe("runWorkerFirst", () => {
  it("covers every Api endpoint", () => {
    const paths: string[] = [];

    HttpApi.reflect(Api, {
      onGroup: () => {},
      onEndpoint: ({ endpoint }) => {
        paths.push(endpoint.path);
      },
    });

    const missed = paths.filter(
      (path) => !workerPaths.some((pattern) => covers(pattern, path))
    );

    expect(paths).toContain("/connections/:provider/install");
    expect(missed).toStrictEqual([]);
  });
});
