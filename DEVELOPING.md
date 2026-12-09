<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Developing `markurtz`

This guide is for working on the site itself: setting up a checkout, the commands you run every day, how the tasks are laid out, and how tests and releases work.

## Prerequisites

Every tool is pinned and installed by [mise](https://mise.jdx.dev), so a laptop, the dev container and CI run the same versions through the same commands. You install only [Git](https://git-scm.com/) and mise ([installation guide](https://mise.jdx.dev/getting-started.html), then [activate it in your shell](https://mise.jdx.dev/getting-started.html#activate-mise)). The tools are locked for Linux (x64 and arm64) and macOS on Apple silicon.

## Setup

```bash
git clone https://github.com/markurtz/markurtz.git
cd markurtz
mise trust              # allow this repository's .config/mise/config.toml
mise run setup --hooks  # install the pinned tools, the packages and the commit hook; never prompts
mise run check          # the quick check: it should pass on a fresh clone
mise run serve          # the site at http://localhost:4321/ with live reload
```

Run `setup --hooks` once after cloning; afterwards plain `mise run setup` keeps the tools and packages current and leaves the hook alone. The dev container installs mise and runs `mise run setup` for you.

## Verbs

Every command is a mise task. Nine verbs cover everything, in three groups:

| Group | Command | What it does |
| :---- | :------ | :----------- |
| Workspace | `mise run setup` | Installs the tools and the packages, and never touches the commit hook. `--hooks` also installs the hook; `--lock` only writes `mise.lock` and `actions.lock` |
| Workspace | `mise run format` | Rewrites files into their format, and writes `src/styles/tokens.css` and the README's site blocks. `--check` only reports |
| Workspace | `mise run clean` | Removes build output and tool caches; `--all` also removes `node_modules`. Never a tracked file or `.env` |
| Verify | `mise run lint` | Static checks, the site's type check included |
| Verify | `mise run test` | Tests by type and level: unit smoke by default (see [Testing](#testing)) |
| Verify | `mise run scan` | Secret, tool, dependency, workflow and licence scans; `--sarif-dir <dir>` writes SARIF reports |
| Build | `mise run build` | Builds the site into `out/` for `/`; `--target dev` builds for `/dev/` and `--target pr-<n>` for `/pr-<n>/` |
| Build | `mise run serve` | Runs the site's dev server with live reload |
| Build | `mise run check` | The quick check: `format --check`, `lint` and `test`. The commit hook runs `check --changed` |

File paths limit `format`, `lint` and `check`, such as `mise run format README.md`. `--changed` limits them to the tracked files that differ from `HEAD`, and `test` to the tests related to them.

## How the tasks are laid out

The tasks run in three tiers. A root verb runs the same-named task of `repo` and of each app; an app task runs its own tools and calls the toolchain tasks its files need, passing its paths.

| Block | Kind | What it holds | Tasks |
| :---- | :--- | :------------ | :---- |
| `repo` | The root's own block | Every file no app owns: the top-level Markdown, the workflows and `.config/` | `setup`, `format`, `clean`, `lint`, `test`, `scan` |
| `web` | App | The Astro site: `src/`, `content/`, `e2e/`, `tests/` | `setup`, `format`, `clean`, `lint`, `test`, `build`, `serve`, `scan` |
| `node` | Toolchain, hidden | pnpm, oxfmt (every JSON, script, style and Astro file), oxlint and the runtime licence allowlist | `setup`, `format`, `clean`, `lint`, `scan` |

Run one block with `mise run <block>:<task>`, such as `mise run web:lint`, or a toolchain task over some paths, such as `mise run node:format src/`. `mise tasks ls` lists the verbs and the block tasks, and `mise tasks ls --hidden` adds the toolchain tasks.

Key locations:

- `.config/mise/config.toml`: settings, `[env]` and the nine verbs, which only forward their flags and paths.
- `.config/mise/tasks/<block>/`: every block task, one file each, such as `repo/lint`. The toolchain tasks set `#MISE hide=true`.
- `lib/` folders beside them hold helpers that mise does not list as tasks: `tasks/lib/task.sh` holds the shared bash helpers (`step` runs and labels one check, `select_files` picks the files a task works on), and `tasks/repo/lib/tokens.ts` and `readme.ts` write `tokens.css` and the README's site blocks for `repo:format`.
- `.config/mise/conf.d/`: the tool pins, one file per block (`repo.toml`, `node.toml`).
- `.config/`: each tool's configuration.

## Environment

mise loads a local `.env` (ignored by git) if you keep one, but no task reads any variable from it in 0.1.0. These variables change a run:

| Variable | What it does |
| :------- | :----------- |
| `SECURITY_OFFLINE` | 1 makes `scan` skip `mise audit` and osv-scanner and run zizmor offline. |
| `GH_TOKEN` | Lets zizmor run its online audits (read-only is enough). |
| `SITE_URL` | The site's public address with a trailing slash, for canonical links, feeds, previews and the sitemap. |
| `PUBLIC_MEDIA_BASE` | Where photos and films are served from, with a trailing slash; unset serves `public/media/`. |

`ASTRO_TELEMETRY_DISABLED` is always on, so the Astro CLI sends no usage data of its own while it builds.

## Quality Checks

- **Formatting:** [rumdl](https://rumdl.dev) for Markdown, [yamlfmt](https://github.com/google/yamlfmt) for YAML, [tombi](https://tombi-toml.github.io/tombi/) for TOML, [shfmt](https://github.com/mvdan/sh) for shell and [oxfmt](https://oxc.rs/docs/guide/usage/formatter) for JSON, JavaScript, TypeScript, CSS and Astro.
- **Linting:** rumdl, [yamllint](https://yamllint.readthedocs.io/), tombi, [ShellCheck](https://www.shellcheck.net/), [typos](https://github.com/crate-ci/typos), [jactionlint](https://github.com/jdx/jactionlint), [reuse](https://reuse.software) for licensing, [lychee](https://lychee.cli.rs) for local links, a CHANGELOG check, [oxlint](https://oxc.rs/docs/guide/usage/linter) and `astro check`.
- **Scans:** [gitleaks](https://github.com/gitleaks/gitleaks), `mise audit`, [osv-scanner](https://google.github.io/osv-scanner/), [zizmor](https://docs.zizmor.sh/) and the runtime licence allowlist.

## Testing

`mise run test` takes a type and a level, which mix freely. With no type it runs `--unit`, and with no level `--smoke`.

| Flag | What it runs |
| :--- | :----------- |
| `--unit` | Vitest over `tests/`, in jsdom, with every network request mocked |
| `--int` | lychee over every Markdown link, external ones included (needs the network) |
| `--e2e` | Builds the site, serves it with `astro preview` and runs Playwright with axe over `e2e/`: Chromium at smoke, all three browsers above |
| `--smoke` | Tests tagged `@smoke` |
| `--sanity` | Tests tagged `@smoke` or `@sanity` |
| `--regression` | Every test |
| `--on-pr`, `--on-main`, `--on-nightly`, `--on-weekly` | Add the tests tagged `@on_pr`, `@on_main`, `@on_nightly` or `@on_weekly`, which run only when their flag is given |
| `--changed` | Only the tests related to files that differ from `HEAD` |
| `--cov` | V8 coverage; fails below the thresholds in `vitest.config.ts`, which rise when a run beats them. Use it with `--regression` |

A test is tagged in its title: a `describe` name such as `"routes @smoke"`, or Playwright's `tag` option.

## Git Hook

`mise run setup --hooks` installs the pre-commit hook with [prek](https://prek.j178.dev); plain `setup` never installs or removes it, and `prek uninstall` removes it. On each commit it fixes file hygiene, runs `mise run check --changed` and scans the staged changes for secrets. It is a quick check; CI is the gate. If it fails, run the command it names, stage the fixes and commit again.

## Dependency Policy

- **Updates:** Renovate opens grouped pull requests from `.github/renovate.json5`, including the mise pins in `.config/mise/conf.d/`. A release must be 7 days old first, so a bad release has time to be pulled; `pnpm-workspace.yaml` enforces the same age locally.
- **pnpm's version** is the `packageManager` field in `package.json`; the mise pin is only the pnpm to start from.
- **New dependencies** need a reason in the pull request, a licence on the allowlist in `node:scan`, and an active upstream.
- **Vulnerabilities** are found by `osv-scanner`; an ignore in `.config/osv-scanner.toml` needs a reason and an expiry date.

## Releasing

The version and the CHANGELOG are written by hand for now. Before a release, move the `[Unreleased]` entries in `CHANGELOG.md` into a `## [X.Y.Z] - YYYY-MM-DD` section; `mise run lint` checks the sections are in order. A release builds the site for `/` with `mise run build`, `main` builds for `/dev/`, and each pull request's preview for `/pr-<n>/`. Publishing them is the GitHub workflows' job.

## Troubleshooting

- **A tool is missing or the wrong version:** run `mise run setup`, then `mise doctor`. Make sure mise is [activated](https://mise.jdx.dev/getting-started.html#activate-mise) in your shell, so the pinned tools come first on your `PATH`.
- **`format --check` says tokens.css or the README is out of date:** run `mise run format` and commit the result. Edit `design/tokens.json` or `content/`, never the generated files.
- **Link check failures:** `mise run lint` checks local links; `mise run test --int` checks external ones too. For an external link that is down, wait before adding it to `.config/lychee.toml`.
