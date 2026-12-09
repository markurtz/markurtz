<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# .github

The CI, release and repository settings. Workflows use the built-in token only; the one variable is in [SECRETS.md](SECRETS.md), and releases are described in [DEVELOPING.md](../DEVELOPING.md#releasing).

## Workflows

| Workflow | Trigger | What it runs |
| :------- | :------ | :----------- |
| `pr.yml` | Pull request, merge queue, dispatch | `ci.yml` at sanity, dependency review, then the required `ci-ok` |
| `pr-hygiene.yml` | PR opened or edited; dispatch for release PRs | The Conventional Commit title and body rules: the required `pr \| hygiene` |
| `pr-report.yml` | After each `pr.yml` run | Labels the PR by path and keeps one report comment current |
| `ci.yml` | Called by the others | Stage jobs quality, security, test, build and e2e, each fanned out over the changed blocks with the verb, behind the `stage \| *` gates |
| `main.yml` | Push to `main` | `ci.yml` at regression, every block, then `deploy.yml` |
| `deploy.yml` | Called by main, release and periodic | One Pages artifact: the newest `v*` tag at `/`, `main` at `/dev/` |
| `release.yml` | Push to `main` or `release/*`, dispatch | Keeps the `release: vX.Y.Z` PR current; on its merge tags, releases and deploys; `cut` creates `release/vX.Y` |
| `periodic.yml` | 06:23 UTC daily | `ci.yml` at nightly Monday to Saturday (skipped when `main` is unchanged), weekly on Sunday with `scan --settings` and a redeploy |
| `security.yml` | PR, `main`, daily | CodeQL (PRs, `main`, Mondays) and the daily full-history `mise run scan` |
| `maintenance.yml` | PR closed, yearly | Evicts a closed PR's caches; opens the yearly policy review |

Test level per run: pull requests sanity, `main` regression, periodic nightly or weekly, and a PR labelled `ci:full` weekly with every block.

## Actions and scripts

| Path | What it does |
| :--- | :----------- |
| `actions/ci-failure` | Opens, updates or closes one `ci-failure` issue per workflow |
| `actions/pr-info` | Reads a PR's number, origin and labels from the API |
| `actions/setup` | Egress firewall, mise from its lock, pnpm and Playwright caches, then `mise run setup` |
| `scripts/blocks.mjs` | Lists each stage's blocks from `filters.yml` and `mise tasks ls` |
| `scripts/release.mjs` | Works out the next version and writes the CHANGELOG section and `package.json` version |

## Settings and policy files

| File | What it is |
| :--- | :--------- |
| `settings.toml` | Repository settings as code: `mise run lint` checks it, `scan --settings` lists drift, `setup --settings` applies it |
| `filters.yml` | The paths that mark each block changed, for `ci.yml` |
| `labeler.yml` | The `block:*` labels `pr-report.yml` puts on PRs |
| `renovate.json5` | Dependency updates by Mend's hosted Renovate app |
| `CODEOWNERS` | Owners, and the release manager for `CHANGELOG.md` and `package.json` |
| `SECRETS.md` | The variables the workflows read |
| `SECURITY.md`, `VULNERABILITY_REPORT.yml`, `security-insights.yml` | The security policy, the report form and its metadata |
| `ACCESSIBILITY.md` | The accessibility statement |
| `PULL_REQUEST_TEMPLATE.md`, `ISSUE_TEMPLATE/` | The PR and issue forms |

`mise run lint` fails when a workflow, action or script is missing from these tables.
