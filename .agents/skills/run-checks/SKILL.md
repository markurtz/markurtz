---
name: run-checks
description: Run the repository's checks in the right order and read each tool's failures. Use before every commit and as the last step before opening a pull request.
---

<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
Managed by markurtz/hello-agentic (version in .copier-answers.yml) — local edits are kept by copier update but may conflict
-->

# Run Checks

Every check is a mise verb, the same locally and in CI. Run them from the repository root.

## Order

1. `mise run format` rewrites files. Run it first so later checks see formatted code.
1. `mise run check` is the local gate: format check, lint, types, unit tests, and derived files up to date. It must pass before you open or update a pull request.
1. `mise run security` when you changed dependencies, workflows, Dockerfiles or anything that could hold a secret.
1. `mise run test-int` when you changed links, docs or behavior that crosses modules.

While iterating, `mise run check:fast` runs format checks and per-file linters on changed files plus full-project type checks.

## Reading Failures

| Output prefix | Tool | Fix |
| :------------ | :--- | :-- |
| `-- core: markdown` | rumdl | `mise run format`, then fix the rule named in the message (for example MD057, a broken relative link) |
| `-- core: yaml` | yamlfmt, yamllint | `mise run format`; yamllint messages name the line and rule |
| `-- core: toml` | tombi | `mise run format`; lint errors are TOML syntax or schema errors |
| `-- core: json` | oxfmt | `mise run format`; if a generated file changed, update its generator (`mise run gen`) |
| `-- core: shell` | shfmt, ShellCheck | `mise run format`; ShellCheck codes (SC2086, ...) link to their wiki page |
| `-- core: spelling` | typos | Fix the word, or add a real project word to `.config/typos.toml` under `[default.extend-words]` |
| `-- core: workflows` | jactionlint (`core:lint`), zizmor (`core:security`) | Fix the workflow; never disable a zizmor rule without a comment saying why |
| `-- core: licensing` | reuse | Add the two-line SPDX header to the new file, or an entry in `REUSE.toml` for formats without comments |
| `gen --check` | agents:gen, repo:gen | Run `mise run gen` and commit the result; never edit generated files by hand |

## Rules

- Never skip, disable or weaken a check to make it pass. Fix the cause, or stop and say what blocks you.
- Report the commands you ran and their results in the pull request's "Agent Work" section.
