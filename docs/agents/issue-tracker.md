# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues on `ahargunyllib/padukan`. Use the `gh` CLI for all operations. Do not use local Markdown files as the issue tracker.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body "..."`. Use a heredoc for multi-line bodies. Name things with the terms in `GLOSSARY.md`.
- **Read an issue**: `gh issue view <number> --json number,title,body,labels,comments`.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'`, with `--label` and `--state` filters as needed.
- **Make an issue a sub-issue of a parent**: `gh issue create --parent <parent> ...`, or `gh issue edit <parent> --add-sub-issue <child>` afterwards.
- **Blocking**: use GitHub's native issue dependencies. Add an edge with `gh issue create --blocked-by <n>,<n> ...` or `gh issue edit <child> --add-blocked-by <blocker>`. A ticket is unblocked when every blocker is closed.
- **Count open blockers**: `gh api repos/ahargunyllib/padukan/issues/<n> --jq .issue_dependencies_summary.blocked_by`. It counts open blockers only, so 0 means the ticket can start.
- **Comment on an issue**: `gh issue comment <number> --body "..."`
- **Apply or remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`. The triage labels are in [triage-labels.md](./triage-labels.md).
- **Close**: post the explanation with `gh issue comment <number> --body "..."`, then `gh issue close <number>`. On an issue that is already closed, `gh issue close --comment` drops the comment and still exits 0.
- **Link a pull request**: put `Closes #<number>` in the pull request description.

`gh` infers the repo from `git remote -v`. Before the first `gh issue create` of a session, check the target with `gh repo view --json nameWithOwner`. It must print `ahargunyllib/padukan`.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external pull requests as feature requests. `/triage` reads this flag.)_

GitHub shares one number space across issues and pull requests, so a bare `#42` may be either: try `gh pr view 42`, then `gh issue view 42`.

## Milestones

Each roadmap milestone in [docs/roadmap.md](../roadmap.md) (M0 to M7) is a GitHub milestone with the same name. An issue or pull request for roadmap work belongs to one milestone: `gh issue create --milestone "<name>" ...` or `gh pr create --milestone "<name>" ...`.

A Provider in the roadmap's Backlog has a closed milestone named `Deferred: <Provider>`, such as `Deferred: GitLab Issues`. When it goes back on the roadmap, rename and reopen that milestone with its new number. A backlog feature has no milestone until it goes back on the roadmap.

When a pull request renumbers, adds or removes a roadmap milestone, update the GitHub milestones to match in the same task. For example, deferring Jira and Trello moved GitHub Issues from M4 to M3, so the `M4: GitHub Issues` milestone became `M3: GitHub Issues`.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: a single issue labelled `wayfinder:map`, holding the Notes, Decisions so far and Fog sections. `gh issue create --label wayfinder:map`.
- **Child ticket**: an issue linked to the map as a GitHub sub-issue (see **Make an issue a sub-issue of a parent**). Label it `wayfinder:<type>`, where the type is `research`, `prototype`, `grilling` or `task`. Once claimed, the ticket is assigned to the person driving it.
- **Blocking**: see **Blocking** under Conventions.
- **Frontier query**: list the map's open sub-issues with no assignee and no open blocker, in map order. The first one wins. `gh api --paginate repos/ahargunyllib/padukan/issues/<map>/sub_issues --jq '.[] | select(.state == "open" and (.assignees | length) == 0 and .issue_dependencies_summary.blocked_by == 0) | "#\(.number) \(.title)"'`.
- **Claim**: `gh issue edit <n> --add-assignee @me`. This is the session's first write.
- **Resolve**: `gh issue comment <n> --body "<answer>"`, then `gh issue close <n>`, then add the gist and a link to the map's Decisions so far.
