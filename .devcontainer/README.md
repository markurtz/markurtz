<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# .devcontainer

A dev container for VS Code (or any editor that reads `devcontainer.json`): the image and features listed there, with mise installing every pinned tool. It runs `mise run setup` when it is created, so `mise run check` passes with no further setup.

- **Open it:** install the Dev Containers extension, open the repository and run **Dev Containers: Reopen in Container**; or open it in GitHub Codespaces.
- **Editor settings and extensions** in `devcontainer.json` are a copy that `mise run format` writes from `.vscode/settings.json` and `.vscode/extensions.json`. Edit those, never this copy; `format --check` fails when they differ.
- Everything else in `devcontainer.json` is edited by hand.
