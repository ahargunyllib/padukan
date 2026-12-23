import ultracite from "ultracite/oxfmt";
import antiSlop from "ultracite/oxlint/anti-slop";
import core from "ultracite/oxlint/core";
import vitest from "ultracite/oxlint/vitest";
import { defineConfig } from "vite-plus";

const ignorePatterns = [
  ...(core.ignorePatterns ?? []),
  ...(ultracite.ignorePatterns ?? []),
];

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  fmt: {
    ...ultracite,
    ignorePatterns,
  },
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      // Effect style: named generator functions, yield-less Effect.gen, Schema/Context classes,
      // and a namespace that shares its name with a type.
      "func-names": "off",
      "require-yield": "off",
      "max-classes-per-file": "off",
      "no-redeclare": "off",
      "unicorn/throw-new-error": "off",
      "oxc/no-barrel-file": "off",
      "unicorn/no-array-method-this-argument": "off",
      "anti-slop/no-shape-in-symbol-names": "off",
    },
    options: { typeAware: true, typeCheck: true },
    extends: [core, vitest, antiSlop],
    overrides: [
      {
        // The service worker is plain JavaScript served as is. No tsconfig
        // covers it, so the type-aware rules see every value as `any`.
        files: ["apps/web/public/sw.js"],
        rules: {
          "typescript/no-unsafe-argument": "off",
          "typescript/no-unsafe-assignment": "off",
          "typescript/no-unsafe-call": "off",
          "typescript/no-unsafe-member-access": "off",
          "typescript/no-unsafe-return": "off",
          "anti-slop/no-runtime-typeof": "off",
        },
      },
    ],
    ignorePatterns,
    plugins: [],
  },
  run: {
    cache: true,
  },
});
