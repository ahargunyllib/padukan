# The web app is written in Effect UI and served as the Worker's Static Assets

The web app in `apps/web` is written with `effect/ui` 4.2.1, with no React fallback. It is a browser-only app built by Vite and served as Workers Static Assets by the same `api` Worker, on the same origin. The M0 spike built the three things the keyboard model needs: a list with one focused item and `j`/`k`, a filterable menu with number keys, and a `⌘K` command palette. None of them fought the framework. Components are Schemas plus pure `init`, `update` and `view`; page-wide keys are a `HtmlSubscription.keySequences` table; focus moves through `HtmlCommand.focus`; data comes from queries derived from the shared `HttpApi` with `UiHttpApi`; and Scene tests drive the real view with no DOM. That keeps the whole codebase in Effect, as [0001](./0001-effect-alchemy-cloudflare-free.md) intended.

**Status:** accepted (the owner chose Effect UI only).

**Revisit when:** an Effect UI release breaks the app for more than a week, a needed interaction can't be built without leaving the framework, or the gzipped bundle passes 300 kB.

## Considered Options

- **React 19 with `effect/reactivity` and Atom.** The fallback in [architecture.md](../architecture.md). Rejected: the spike found no gap that needed it, and it would split the codebase into two models for state and effects.
- **`Cloudflare.Website.EffectUI`.** Alchemy's resource for an Effect UI app. Rejected for now: it needs `@alchemy.run/frontend-frameworks` and deploys its own Worker, while Padukan already has an Effect Worker with the API, the OAuth callbacks and D1. Static Assets on that Worker cost nothing and keep one Worker.
- **Server rendering with `HtmlServerVite`.** Rejected for v1: every page is behind sign-in, so there is nothing to index, and rendering in the Worker would spend the 10 ms CPU budget on HTML.

## Consequences

- `vp run build` in `apps/web` runs before `alchemy dev` and `alchemy deploy` (the `dev` and `deploy` scripts of `apps/api` do it). The Worker serves `apps/web/dist` with single-page fallback, and runs first for `/health`, `/auth/*`, `/api/*`, `/connections/*/authorize` and `/connections/*/callback`. A new server path must be added to that list, or a page load of it gets the app instead.
- New JSON endpoints go under `/api/`. The browser sends the `session_token` cookie itself, so the client side of `RequireAuth` adds nothing.
- `effect/ui` is marked experimental. `apps/web/tsconfig.json` turns off the `experimentalApiUsage` diagnostic, since every file would warn. Pin `effect` exactly and upgrade on purpose.
- The first build is 446 kB of JavaScript, 155 kB gzipped.

## Workarounds the spike needed

- **File names.** The Effect UI guides name files in PascalCase (`NoteEditor.ts`). The repository's lint rules require kebab-case, so files are `filter-menu.ts` and the exports keep their PascalCase names.
- **Keys inside a field.** `HtmlKeyboard.shortcuts` skips keys typed into a field unless the row sets `whileTyping: true`. A menu's own key table sits on its input, so every row sets it.
- **`j`, `k` and digits in a filterable menu.** The menu's input takes typed text, so `j`, `k` and `1`–`9` move and pick only while the filter is empty. Once something is typed, they are text. See [keyboard.md](../keyboard.md).
- **Scene tests.** A Scene runs no Commands: a test settles the menu's opening `HtmlCommand.focus` by hand, and a parent's Scene stands in for a child with `childEmit`. A failed step throws, so a test asserts with `expect(scene(...)).not.toThrow()`.
- **Module-level browser globals.** A Layer that reads `location` is wrapped in `Layer.suspend`, so tests can import the module.
