<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# .mise

Every command is a mise task. The verbs and their flags are in [DEVELOPING.md](../DEVELOPING.md#verbs); this page is the layout and how to extend it.

## Layout

| Path | What it holds |
| :--- | :------------ |
| `config.toml` | `[settings]`, `[env]` and the nine root verbs, which only forward their flags and paths |
| `conf.d/<block>.toml` | The tool pins for one block (`repo.toml`, `node.toml`, `media.toml`, `infra.toml`) |
| `tasks/<block>/<verb>` | One file per block task, such as `tasks/repo/lint` |
| `tasks/lib/`, `tasks/<block>/lib/` | Helpers: plain files that mise does not list as tasks |

## Tiers

1. **Root verbs** (`mise run lint`) run `tasks/lib/verb.sh`, which runs the same verb of each block in turn and fails if any block did.
2. **App and tool blocks** (`repo`, `web`, `api`, `media`, `infra`) run their own tools and call the toolchain tasks their files need.
3. **Toolchain blocks** (`node`) are hidden (`#MISE hide=true`) and run only when an app calls them or someone names them.

`--block <name>` (repeatable) runs one block down its tiers, such as `mise run lint --block web`. Every block task of a verb declares that verb's whole flag set and ignores flags that mean nothing to it; CI runs one job per block this way.

## Recipes

The rule: no new verbs or tasks. A block gets one task per verb it needs; everything else is a helper. The few named for what only one block does (`infra:plan`, `infra:apply`, `media:studio`, `media:gallery`) are agreed one by one, and `tests/integration/tasks.test.ts` holds the whole list.

**Adding a tool.** Pin it in `conf.d/<block>.toml`, put its configuration in `.config/`, then call it with `step <label> <command>` in the block's verb task. `mise run format` adds the file's row to [.config/README.md](../.config/README.md) with a `TODO` for what the tool is, which `mise run lint` fails on until it is filled in.

**Adding a task to a block.** Copy a sibling: a file at `tasks/<block>/<verb>`, executable, with the SPDX header, `#MISE description`, and the verb's `#USAGE` flags copied from `config.toml`. Source `tasks/lib/task.sh`, run each check with `step`, and end with `exit "$STATUS"`.

**Adding a helper.** A plain, non-executable file in a `lib/` folder: a `.sh` file to `source`, or a `.ts` file the task runs with `node`. Give it a header comment saying which task runs it.

See [DEVELOPING.md](../DEVELOPING.md#how-the-tasks-are-laid-out) for the blocks and their tasks.
