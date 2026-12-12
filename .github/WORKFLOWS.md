<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# .github

The CI, release and repository settings. [SECRETS.md](SECRETS.md) lists every secret and variable the workflows read, and [DEVELOPING.md](../DEVELOPING.md#releasing) describes releases.

`mise run format` keeps the workflow and action tables in step with the files: it adds a row for each new one, writes its trigger, and seeds its description from the file's header comment, or `TODO` when it has none; `mise run lint` fails until the TODO is filled in.

## Workflows

<!-- table:workflows -->

| Workflow | Trigger | What it runs |
| :--- | :--- | :--- |
| `ci.yml` | Called by other workflows | Stage jobs quality, security, test, build and e2e, each fanned out over the changed blocks with the verb, behind the `stage \| *` gates |
| `deploy.yml` | Called by other workflows; dispatch | One Pages artifact: the newest `v*` tag at `/`, `main` at `/dev/` |
| `main.yml` | Push to `main`; called by other workflows | `ci.yml` at regression, every block, then `deploy.yml` |
| `maintenance.yml` | Schedule `19 9 2 1 *` (UTC); PR closed; dispatch | Evicts a closed PR's caches; opens the yearly policy review |
| `periodic.yml` | Schedule `23 6 * * 1-6`, `23 6 * * 0` (UTC); called by other workflows; dispatch | `ci.yml` at nightly Monday to Saturday (skipped when `main` is unchanged), weekly on Sunday with `scan --settings` and a redeploy |
| `pr-hygiene.yml` | Pull request; merge queue; dispatch | The Conventional Commit title and body rules: the required `pr \| hygiene` |
| `pr-report.yml` | After `PR` | Labels the PR by path and keeps one report comment current |
| `pr.yml` | Pull request; merge queue; dispatch | `ci.yml` at sanity, dependency review, then the required `CI result` |
| `release.yml` | Push to `main`, `release/*`; called by other workflows; dispatch | Keeps the `release: vX.Y.Z` PR current; on its merge tags, releases and deploys; `cut` creates `release/vX.Y` |
| `security.yml` | Push to `main`; pull request; schedule `31 5 * * 1`, `41 5 * * *` (UTC); dispatch | CodeQL (PRs, `main`, Mondays) and the daily full-history `mise run scan` |
| `workers.yml` | Called by other workflows | Deploys one environment to Cloudflare Workers |

<!-- /table -->

Test level per run: pull requests sanity, `main` regression, periodic nightly or weekly, and a PR labeled `ci:full` weekly with every block.

## Actions and scripts

<!-- table:actions -->

| Path | What it does |
| :--- | :--- |
| `actions/ci-failure` | Opens, updates or closes one `ci-failure` issue per workflow |
| `actions/pr-info` | Reads a PR's number, origin and labels from the API |
| `actions/setup` | Egress firewall, mise from its lock, pnpm and Playwright caches, then `mise run setup` |
| `scripts/blocks.mjs` | Lists each stage's blocks from `filters.yml` and `mise tasks ls` |
| `scripts/ci-failure.mjs` | The failure notice the ci-failure action runs through actions/github-script |
| `scripts/deploy.mjs` | Builds the Pages root: the newest release, or `main` before the first one |
| `scripts/maintenance.mjs` | Opens the yearly policy review issue for maintenance.yml |
| `scripts/periodic.mjs` | periodic.yml's level and nightly skip, and the Sunday issue for runs that failed to start |
| `scripts/pr-hygiene.mjs` | The pull request body check pr-hygiene.yml runs through actions/github-script |
| `scripts/pr-info.mjs` | The pr-info action's trusted facts about the PR behind a pr.yml run |
| `scripts/pr-labels.mjs` | pr.yml's gate: the `ci:full` label |
| `scripts/pr-report.mjs` | The one report comment pr-report.yml keeps on each PR |
| `scripts/release.mjs` | Works out the next version and writes the CHANGELOG section and `package.json` version |
| `scripts/summary.mjs` | The job summary lines the other scripts write |

<!-- /table -->

## Dry runs

`main.yml`, `release.yml`, `deploy.yml` and `periodic.yml` take a `dry_run` input. A dry run goes through every job but stops before anything leaves the run: each step that pushes, tags, publishes, deploys, comments, labels, dispatches or opens an issue is skipped, or hands `DRY_RUN` to a script that prints what it would do instead. A call to another workflow passes the input on.

Dry runs happen locally, in act: `mise run test` runs the release dry run from the quick tier, and the full set at the regression level ([tests/README.md](../tests/README.md#testing-workflows)). Pull requests don't run them on GitHub. To run one there by hand, dispatch it with `dry_run` set. `tests/unit/github/dry-run.test.ts` fails any step that could leave a dry run unguarded, and [tests/README.md](../tests/README.md#testing-workflows) covers the other workflow tests.

## Settings and policy files

| File | What it is |
| :--- | :--------- |
| `settings.toml` | Repository settings as code: `mise run lint` checks it, `scan --settings` lists drift, `setup --settings` applies it |
| `filters.yml` | The paths that mark each block changed, for `ci.yml` |
| `labeler.yml` | The `block:*` labels `pr-report.yml` puts on PRs |
| `renovate.json5` | Dependency updates by Mend's hosted Renovate app |
| `CODEOWNERS` | Owners, and the release manager for `CHANGELOG.md` and `package.json` |
| `SECRETS.md` | The variables the workflows read |
| `SECURITY.md`, `security-insights.yml` | The security policy (reports go through the Security tab's private reporting) and its metadata |
| `ACCESSIBILITY.md` | The accessibility statement |
| `PULL_REQUEST_TEMPLATE.md`, `ISSUE_TEMPLATE/` | The PR and issue forms |
