# Contributing

## Set up

1. Install [Vite+](https://viteplus.dev) and Node.js 24.
2. Run `vp install`. It also installs the pre-commit hook, which formats and lints staged files.
3. Run `vp run dev`.

## Make a change

1. Create a branch from `main`.
2. Make the change, with its tests and the docs it affects.
3. Run `vp run ready`.
4. Add a changeset with `vp run changeset`. A change that ships nothing adds `vp run changeset --empty`.
5. Open a pull request with a Conventional Commits title, for example `feat(linear): change an Issue's Status`. Squash merge it.

Details: [Releases](docs/engineering/releases.md).
