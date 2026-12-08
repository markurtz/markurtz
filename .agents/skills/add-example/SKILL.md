---
name: add-example
description: Add, change or retire a runnable example under examples/. Use when a task asks for an example or changes the public API an example uses.
---

<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
Managed by markurtz/hello-agentic (version in .copier-answers.yml) — local edits are kept by copier update but may conflict
-->

# Add an Example

`examples/manifest.toml` is the single source of truth: one `[example.<topic>]` table per folder under `examples/`. The index in `examples/README.md`, the docs pages, AGENTS.md and the runner all read it. `examples/CONTRIBUTING.md` has the inclusion rules and the README skeleton.

## Steps

1. Pick one task and name the folder after it in kebab case: `examples/<topic>/`.
1. Copy the shape of a `current` example with the same surfaces. Never copy from a `legacy` or `deprecated` one.
1. Write the code against the public API only. `main()` asserts its own results and exits non-zero when they are wrong.
1. Write `README.md` with the sections in `examples/CONTRIBUTING.md`.
1. Add the `[example.<topic>]` table to `examples/manifest.toml`: `title`, `summary`, and only the fields that differ from `[defaults]` (`surfaces`, `level`, `services`, `env`, `network`, `timeout`).
1. Run the checks:

```bash
mise run gen                         # checks the manifest and rewrites the index
mise run example <topic>             # every surface of the example passes
mise run check
```

## Surfaces

| Surface | Files | Runs as |
| :------ | :---- | :------ |
| `cli` | `cli.md`: a `console` block of `$ command` lines and their output | each command; its output must match (`...` matches any lines) |
| `web` | `web/package.json` (private), the page and a Vitest browser test | `pnpm run check` |

## Retiring an Example

When an API change breaks an example and it cannot be fixed in the same pull request, set `status = "legacy"` (it still works on older releases) or `"deprecated"`, and remove it in the next minor release. Two examples that teach the same thing are merged.

## Rules

- No network or services unless the manifest says so (`network = true`, `services = [...]` with the service in `examples/compose.yaml`).
- No shared helper folder: each example is standalone, and repetition is fine.
- Keep it under a minute.
