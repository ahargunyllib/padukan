# AGENTS.md

## Project

Padukan is a keyboard-first inbox for issues across Linear, GitHub Issues and its own Native tracker. Jira, Trello and other Providers wait in the roadmap's Backlog. It is a personal tool first, built to become a SaaS. Before any design or scope decision, read [docs/product.md](docs/product.md), [GLOSSARY.md](GLOSSARY.md) and the ADRs in [docs/adr/](docs/adr/). [docs/agents/domain.md](docs/agents/domain.md) says how to use them.

## Layout

| Path | Contains |
| --- | --- |
| `apps/` | `apps/api` is the Worker and its `alchemy.run.ts`. `apps/web` is the Effect UI web app, which the Worker serves as Static Assets. |
| `packages/` | Internal libraries: domain schemas, the Provider implementations, persistence. |
| `docs/` | Product, architecture, Provider facts, roadmap, ADRs, engineering runbooks, agent guides. |

The planned packages and the call graph are in [docs/architecture.md](docs/architecture.md). The order of work is in [docs/roadmap.md](docs/roadmap.md).

## Workflow

- `vp run ready` is the check: format, lint, types, unused code (knip) and tests. CI runs the same command.
- Every pull request has a changeset (`vp run changeset`, or `--empty`) and a Conventional Commits title: `type(scope)!: what changed`.
- Every green push to `main` deploys production. D1 migrations are append-only. See [docs/engineering/releases.md](docs/engineering/releases.md).

## Code

- Effect 4 everywhere. Before writing Effect code, run `pnpm exec effect-solutions show <topic>...` for the relevant topics, and check `~/.local/share/effect-solutions/effect` for the v4 API. The Effect docs online mostly describe v3.
- Name things with the terms in `GLOSSARY.md`: **Connection**, **Credential**, **Identity**, **Source**, **Issue**, **Status**, **Status Category**, **Day Plan**.
- Every Provider, including Native, goes through the one Provider interface in [docs/architecture.md](docs/architecture.md). A Provider-specific case in a View or an Action is a design bug.
- Model an absent value as `Option` in Effect code. At a JSON or SQL boundary it stays `null`: use `Schema.OptionFromNullOr`.
- Every Action on an Issue has a key, a command palette entry and an entry in the Issue's right-click menu (`issueMenuGroups` in `issues-view.ts`). For example, `t` adds to Today, and so does "Add to Today" in the menu and the detail panel.
- A link to a path the Worker answers (`/auth/*`, `/connections/*/authorize`, and the rest of `workerPaths` in `apps/api/src/worker-paths.ts`) carries `rel="external"`. Without it the router catches the click and shows the app's "Page not found" until a reload. `markLeavingLinks` in `domain/browser.ts` then shows the link as loading while the Worker redirects. For example, "Sign in with Google" links to `/auth/google` with `rel="external"`.
- In the UI, put an action inside the group it acts on, not in a shared header. For example, the Connections page has one section per Provider, and each section holds that Provider's connect button.
- In a form or a confirm, put the secondary button first in the quiet style and the button that commits last. A confirm opens with focus on the safe button. For example, Rename shows Cancel, then Save, and Disconnect shows Keep, then Disconnect.
- Check each screen at phone width (720px and under) and with a long list, such as 30 Followed Sources. A list that grows with the User's data scrolls inside its own region, so nothing after it leaves the screen. For example, the sidebar's Views and Followed Sources scroll while Sign out stays at its foot, and on a phone they open in a drawer from Menu.
- On a touch screen, a menu lists only what a tap can do, and every item takes the tap, not the scrim behind it. For example, the command palette leaves out Actions on the focused Issue there, since a phone has no focused Issue, and opens with Go to first and the keyboard closed.
- Give every screen the same look. A list draws no lines between its rows. Hover, focus and selection fill a rounded plate set in from the list's edges, with no accent bar. Facts sit in one inset box, like the detail panel's properties. A panel that lies over a View floats inside the frame around the View's card. For example, a Source on the Sources page shows focus the same way as an Issue in My Issues, and a Connection's details look like the panel's properties.
- On a phone, draw a control no bigger than the content it serves, and reach a 44px tap target with a hit area past its edges. For example, the Connections page's connect buttons are 32px with small text, under the size of the Provider's heading, and a View's header fits on three rows: the title, then Layout as icons with Group and Order, then search with Filter.
- Check every runtime path against the Cloudflare Free plan limits in [docs/architecture.md](docs/architecture.md), especially 10 ms of CPU per request. A D1 query binds at most 100 parameters, so a list bound into one (`d1.in`, a batch insert) is capped by its schema or split into chunks. For example, `upsertChanged` looks up a pulled page's Issues 90 at a time, since a GitHub page has no cap. The test D1 in `tests/support/sqlite-d1.ts` refuses more than 100, as D1 does.

## Decisions and issues

- Issues live in GitHub Issues on `ahargunyllib/padukan`. See [Agent skills](#agent-skills).
- Record only decisions the owner made. An ADR drafted for an open decision carries `**Status:** proposed` until the owner accepts it.
- When a person corrects how you built something, apply the fix and add the reusable rule to this file in the same task. State the rule for every feature and give the corrected case as its example. Refine an existing rule rather than add a second one. Domain vocabulary goes to `GLOSSARY.md`, and a decision goes to an ADR.
- Commits and pull requests carry the owner's authorship only: no `Co-Authored-By` trailer for an AI tool and no "Generated with" line. Put this rule in the brief of any session or subagent you start.
- Write pull request descriptions with [.github/pull_request_template.md](.github/pull_request_template.md).

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues on `ahargunyllib/padukan`, through the `gh` CLI. See [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md).

### Triage labels

The five default triage labels, each named after its role: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human` and `wontfix`. See [docs/agents/triage-labels.md](docs/agents/triage-labels.md).

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See [docs/agents/domain.md](docs/agents/domain.md).

## Writing

Write docs in plain English: short sentences, active voice, one term per concept, and the glossary's terms. Link with relative Markdown links.

<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite, and it invokes Vite through `vp dev` and `vp build`. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

Docs are local at `node_modules/vite-plus/docs` or online at https://viteplus.dev/guide/.

## Built-in Commands vs Scripts

`vp <name>` runs a built-in command. `vp run <name>` runs a `package.json` script or a `vite.config.ts` task. Scripts cannot overwrite built-ins, so `vp dev` and `vp run dev` may do different things. Check `package.json` and `vite.config.ts` first, and run `vp run <name>` when the project defines a script or task with that name.

## Running Scripts

Run TypeScript and JavaScript files with `vpx <file>`, for example `vpx ./scripts/seed.ts --dry-run`. It handles enums, decorators, JSX, and tsconfig `paths`, so do not add `tsx` or `ts-node` to run scripts. `vpx --watch <file>` reruns the file when a file it uses changes, in place of `tsx watch`. `vp node <file>` runs plain Node.js.

## Tool Versions

Run `vp toolchain` to show versions and relationships in the active Vite+ release. Add a tool name to select part of the graph. For example, run `vp toolchain vite`. Use `--global` to ignore the local `vite-plus` package. Use `vp why <package>` to show the package-manager dependency graph.

## Review Checklist

- [ ] Run `vp install` after pulling remote changes and before getting started.
- [ ] Run `vp check` and `vp test` to format, lint, type check and test changes.
- [ ] Check if there are `vite.config.ts` tasks or `package.json` scripts necessary for validation, run via `vp run <script>`.
- [ ] If setup, runtime, or package-manager behavior looks wrong, run `vp env doctor` and include its output when asking for help.

<!--VITE PLUS END-->
