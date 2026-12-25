<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# .mise

Every command is a mise task. The verbs and their flags are in [DEVELOPING.md](../DEVELOPING.md#verbs); this page is the layout and how to extend it.

## Layout

The root's `.mise/` holds what the whole repo shares and the repo's own tasks. Every project (each app, package and tool, `infra/` and the joined tests in `tests/`) has a `.mise/` of its own beside its code, with its tools and tasks.

| Path | What it holds |
| :--- | :------------ |
| `config.toml` | `[settings]`, `[env]`, the nine root verbs, which only forward their flags and paths, and the shared TypeScript task templates (`ts:<verb>`) |
| `conf.d/<block>.toml` | The root's tool pins (`repo.toml`, `node.toml`); a project pins its own tools in its `.mise/config.toml` |
| `tasks/<block>/<verb>` | The repo's own tasks and the hidden node tasks, one file each, such as `tasks/repo/lint` |
| `tasks/<block>/lib/` | Helpers only that block's tasks use |
| `lib/` | Helpers every project's tasks use: `task.sh` (`step`, `select_files`), `verb.sh` (the root verbs), and `ts/`, the scripts behind the TypeScript task templates; and `coverage.ts`, which no task runs: the Vitest configs read each project's coverage bar through it |
| `locks/` | The lockfiles of tools mise installs through another package manager |
| `tests/` | The tests of all of the above, and the rules over the whole repo |
| `<project>/.mise/config.toml` | A project's tools and tasks: a task that is the shared one says `extends = "ts:<verb>"`, a one-line task says its `run` |
| `<project>/.mise/tasks/`, `lib/` | A project's own task scripts and their helpers |

`mise.lock`, at the root, pins every project's tools.

## Tiers

1. **Root verbs** (`mise run lint`) run `lib/verb.sh`, which runs the same verb of the repo and of each project in turn, each in its own folder, and fails if any did.
2. **Projects and the repo** (`//apps/web:lint`, `//:repo:lint`) run their own tools and call the node tasks their files need. Inside a project's folder, `mise run lint` runs that project's alone.
3. **The node tasks** (`//:node:*`) are hidden (`#MISE hide=true`) and run only when a project calls them or someone names them.

`--block <name>` (repeatable) runs one project by its folder's name, the repo's own checks (`repo`) or a group (`apps`, `packages`, `tools`), such as `mise run lint --block web`; a wrong name lists the real ones. Every task of a verb declares that verb's whole flag set and ignores flags that mean nothing to it; CI runs one job per block this way, with the packages as one job.

## Recipes

The rule: no new verbs or tasks. A project gets one task per verb it needs; everything else is a helper. The few named for what only one project does (`//infra:plan`, `//infra:apply`) are agreed one by one, and `tests/integration/tasks.test.ts`, in this folder, holds the whole list.

**Adding a tool.** Pin it in the `.mise/config.toml` of the project that runs it (or `conf.d/` for the repo's own), put its configuration in `.config/`, then call it with `step <label> <command>` in that project's verb task. Run `mise run setup --lock` so `mise.lock` holds it, and add each host it downloads from to `.github/egress-hosts.txt`, or CI's firewall blocks its install. `mise run format` adds the file's row to [.config/README.md](../.config/README.md) with a `TODO` for what the tool is, which `mise run lint` fails on until it is filled in.

**Adding a project.** Give it a `.mise/config.toml`. A TypeScript project's tasks are the shared ones: `[tasks.<verb>]` with `extends = "ts:<verb>"` for each of `setup`, `format`, `lint`, `test`, `scan` and `clean`. Add its folder to `.github/filters.yml`, which CI and the pull request labels both read, its tasks to `PROJECTS` in `tests/integration/tasks.test.ts`, and, unless it is a package (the packages share `block:packages`), its `block:<name>` label to `.github/settings.toml`.

**Adding a task to a project.** When the shared one won't do, a script at `<project>/.mise/tasks/<verb>`, executable, with the SPDX header, `#MISE description`, and the verb's `#USAGE` flags copied from the root's `config.toml`. Source `"$MISE_MONOREPO_ROOT/.mise/lib/task.sh"`, run each check with `step`, and end with `exit "$STATUS"`. It runs in the project's folder.

**Adding a helper.** A plain, non-executable file in a `lib/` folder: a `.sh` file to `source`, or a `.ts` file the task runs with `node`. Give it a header comment saying which task runs it.

See [DEVELOPING.md](../DEVELOPING.md#how-the-tasks-are-laid-out) for the blocks and their tasks.
