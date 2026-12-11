# Domain docs

How agents use this repo's product and domain docs. The repo has a single context: one `GLOSSARY.md` and one `docs/adr/`, both at the root. Schema, endpoints and code layout are not documented here beyond the plan in `docs/architecture.md`. Once code exists, the code is the source of truth for them.

## Before answering or exploring, read these

- **`GLOSSARY.md`** (single context): the domain vocabulary.
- **`docs/product.md`**: who Padukan is for, what it does, its principles and non-goals.
- **`docs/keyboard.md`**: the keyboard model. Every new interaction must fit it.
- **`docs/providers.md`**: verified facts per Provider (auth, API, limits, Status mapping). Recheck a fact against the Provider's docs before building on it, then update the date.
- **`docs/adr/`**: decisions and why they were made.

## Use the glossary's vocabulary

When your output names a domain concept (an issue title, a type name, a test name), use the term defined in `GLOSSARY.md`. Do not drift to the synonyms it lists under _Avoid_. For example, write **Connection**, not "account" or "integration".

If the concept you need is not in the glossary yet, that is a signal. Either you are inventing language the project does not use (reconsider), or there is a real gap (add it with the `/domain-modeling` skill).

## Flag ADR conflicts

If your output contradicts an ADR, say so explicitly rather than overriding it silently:

> _Contradicts ADR-0004 (polling-first sync), but worth reopening because…_

## ADR format

Use the `/domain-modeling` ADR format (a title and a short paragraph; optional Status, Considered Options, Consequences), plus one required line:

```md
**Revisit when:** <the evidence that would reopen this decision>
```
