---
name: adopt-hello-agentic-update
description: Resolve a copier update from the template, including conflicts and migrations. Use on copier update pull requests.
---

<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
Managed by markurtz/hello-agentic (version in .copier-answers.yml) — local edits are kept by copier update but may conflict
-->

# Adopt a Template Update

The weekly copier update pull request brings template improvements. To work on one:

1. Read the template's changelog section for the new version, especially its **Migrations** heading.
1. Resolve conflicts. Files with a "Managed by markurtz/hello-agentic" header come from the template: prefer the template's version and re-apply only deliberate local changes. Other files belong to this repository: keep local content.
1. Run `mise run gen` so derived files match the new template, then `mise run check`.
1. List every conflict you resolved, and how, in the pull request description.

## Rules

- Never edit `.copier-answers.yml` by hand; change answers with `copier update --data key=value`.
- Tool pins in `.config/mise/conf.d/` are owned by this repository after the first render; the template does not overwrite them.
