---
name: add-package
description: Add a block or package to the repository the supported way. Use when a task needs a new language, app or site.
---

<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
Managed by markurtz/hello-agentic (version in .copier-answers.yml) — local edits are kept by copier update but may conflict
-->

# Add a Block or Package

Blocks come from the template, so adding one is a template operation, not a hand edit:

```bash
mise run hello-agentic:blocks   # choose the blocks to turn on
mise run gen               # regenerate AGENTS.md, CODEOWNERS, Renovate, labels, ...
mise run check
```

`hello-agentic:blocks` re-runs copier with the new selection, which renders the block's folder, tool pins (`.config/mise/conf.d/<block>.toml`), tasks and workflow jobs. Commit everything it writes in one pull request scoped to the new block.

## Rules

- Never copy another repository's block files by hand; they would miss the pins, tasks and CI jobs.
- Tool pins in `.config/mise/conf.d/` are protected paths: a maintainer reviews changes to them.
