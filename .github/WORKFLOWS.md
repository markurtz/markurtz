<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# .github

The CI, release and repository settings. [SECRETS.md](SECRETS.md) lists every secret and variable the workflows read, and [DEVELOPING.md](../DEVELOPING.md#releasing) describes releases.

`mise run format` keeps the workflow and action tables in step with the files: it adds a row for each new one, writes its trigger, and seeds its description from the file's header comment, or `TODO` when it has none; `mise run lint` fails until the TODO is filled in.

## Workflows

<!-- table:workflows -->

| Workflow | Trigger | What it runs |
| :--- | :--- | :--- |
| `ci-failure.yml` | Called by other workflows | Opens, updates or closes one `ci-failure` issue per workflow, from what became of the caller's jobs |
| `ci.yml` | Called by other workflows | Stage jobs quality, security, test, build and e2e, each fanned out over the changed blocks with the verb, behind the `Quality gate`, `Functional gate`, `Build gate` and `E2E gate` jobs |
| `deploy.yml` | Called by other workflows; dispatch | Both environments through `workers.yml`: the newest `v*` tag's code with `main`'s content to `markurtz.com`, `main` to `dev.markurtz.com`, each checked live after it deploys |
| `main.yml` | Push to `main`; called by other workflows | `ci.yml` at regression, every block, then `deploy.yml` of the tested commit to dev, and to production too when its content changed; an infra plan applied when it has anything to apply |
| `maintenance.yml` | Schedule `19 9 2 1 *` (UTC); PR closed; dispatch | Evicts a closed PR's caches; opens the yearly policy review |
| `periodic.yml` | Schedule `23 6 * * 1-6`, `23 6 * * 0` (UTC); called by other workflows; dispatch | `ci.yml` at nightly Monday to Saturday (skipped when `main` is unchanged), weekly on Sunday with `scan --settings` and a redeploy |
| `pr-hygiene.yml` | Pull request; dispatch | The Conventional Commit title and body rules: the required `Title and template` |
| `pr-report.yml` | After `PR` | Labels the PR by path and keeps one report comment current, saying whether a change to content goes live on merge |
| `pr.yml` | Pull request; dispatch | `ci.yml` at sanity (smoke for content alone), dependency review, then the required `CI result`; a change to content built with the released code, which never blocks |
| `release.yml` | Push to `main`, `release/*`; called by other workflows; dispatch | Keeps the `release: vX.Y.Z` PR current; on its merge tags, releases and deploys; `cut` creates `release/vX.Y` |
| `security.yml` | Push to `main`; pull request; schedule `31 5 * * 1`, `41 5 * * *` (UTC); dispatch | CodeQL (PRs, `main`, Mondays) and the daily full-history `mise run scan` |
| `workers.yml` | Called by other workflows | Deploys one environment to Cloudflare Workers (the client Worker only with the site), notes on production's deployment the content it put live, then checks its live pages; keeps production's "Content waiting on a release" issue |

<!-- /table -->

Test level per run: pull requests sanity (smoke when they change content alone), `main` regression, periodic nightly or weekly, and a PR labeled `ci:full` weekly with every block.

## Actions and scripts

<!-- table:actions -->

| Path | What it does |
| :--- | :--- |
| `actions/firewall` | Start the egress firewall with the job's hosts from .github/egress-hosts.txt |
| `actions/network` | Report the hosts the job reached outside its list, and whether a failure was the network's |
| `actions/pr-info` | Reads the PR's number from the API |
| `actions/setup` | Egress firewall with the job's hosts, mise from its lock, pnpm and Playwright caches, then `mise run setup` |
| `scripts/blocks.mjs` | Lists each stage's blocks from `filters.yml` and `mise tasks ls` |
| `scripts/ci-failure.mjs` | The failure notice `ci-failure.yml` runs through actions/github-script |
| `scripts/content.mjs` | What counts as content, which goes live without a release, and its `content:` commit type |
| `scripts/deploy-build.mjs` | Builds the production site: the newest release's code with `main`'s content, or `main` before the first release, from either site layout; says whether a content merge changed anything since what is live, and tries a pull request's content on the released code |
| `scripts/deploy-check.mjs` | Checks what a Workers deploy put live: the home page, each page whose content changed, the client page and the Worker's refusal of a made-up link |
| `scripts/deploy-live.mjs` | Says what content is live, from the notes deploys leave on production's deployments, and writes a deploy's note |
| `scripts/deploy-notice.mjs` | Opens, rewrites or closes production's "Content waiting on a release" issue |
| `scripts/deploy-run.mjs` | What the deploy's parts share: running a command, what git says about `main` and the releases, and trying GitHub or a page again |
| `scripts/deploy.mjs` | The production deploy's command line (`root`, `changed`, `try`, `note`, `check`), over the `deploy-*.mjs` parts |
| `scripts/egress.mjs` | Reads .github/egress-hosts.txt, the one list of hosts CI jobs may reach, and matches hosts against it |
| `scripts/maintenance.mjs` | Opens the yearly policy review issue for maintenance.yml |
| `scripts/network.mjs` | The Network check |
| `scripts/periodic.mjs` | periodic.yml's level and nightly skip, and the Sunday issue for runs that failed to start |
| `scripts/pr-hygiene.mjs` | The pull request body check pr-hygiene.yml runs through actions/github-script |
| `scripts/pr-info.mjs` | The pr-info action's lookup of the PR behind a pr.yml run |
| `scripts/pr-labels.mjs` | pr.yml's gate: the `ci:full` label |
| `scripts/pr-report.mjs` | The one report comment pr-report.yml keeps on each PR |
| `scripts/release.mjs` | Works out the next version from the commits that aren't content, and writes the CHANGELOG section, with its Content list, and `package.json` version |
| `scripts/summary.mjs` | The job summary lines the other scripts write |

<!-- /table -->

## Dry runs

`main.yml`, `release.yml`, `deploy.yml`, `workers.yml` and `periodic.yml` take a `dry_run` input. A dry run goes through every job but stops before anything leaves the run: each step that pushes, tags, publishes, deploys, comments, labels, dispatches or opens an issue is skipped, or hands `DRY_RUN` to a script that prints what it would do instead. A call to another workflow passes the input on.

Dry runs happen locally, in act: `mise run test --int` plans every workflow and runs `ci.yml`'s changes job at the sanity level, and runs every `ci.yml` stage at regression and above ([tests/README.md](../tests/README.md#testing-workflows)); it never runs act at smoke or in CI. Pull requests don't run them on GitHub. To run one there by hand, dispatch it with `dry_run` set. `.github/tests/unit/dry-run.test.ts` fails any step that could leave a dry run unguarded, and [tests/README.md](../tests/README.md#testing-workflows) covers the other workflow tests.

## Network access

Every job on a runner of its own starts the egress firewall (bullfrogsec/bullfrog) first after checkout, through one action, `actions/firewall`: the setup action runs it, and a job with no setup runs it itself with GitHub's hosts alone. A job that only calls GitHub's API runs on the small runner, holds no secret, and starts none. The hosts jobs may reach live in one file, `egress-hosts.txt`, in groups, each host with the reason a job needs it.

- **Pull requests only log.** Their jobs hold no secrets and a read-only token, so the firewall records connections instead of blocking them. The `Network` job in `ci.yml` then lists every host any job reached outside its list, with the line to add, and fails, since `main` would block those hosts. Every other job blocks: `main`, the deploys, the releases, the periodic runs and the `Infra plan` job, which holds the plan token. Two more only log, wherever they run: a run at the weekly level, whose link check may reach any host, and CodeQL, whose job ends with the same network report.
- **Each job ends with a network report** (`actions/network`). When a job fails, it says which kind of failure it was: a `Network failure` names the blocked host, or a download host that failed every retry, and a `Code failure` notice says the firewall blocked nothing.
- **Adding a host:** paste the line the `Network` check or the failure gives into the right group of `egress-hosts.txt`, with a real reason. A host only some jobs need goes in its own group and in those jobs' setup `allow` input, or in `[site]` for the jobs with `site: true`. A host jobs touch but don't need goes in `[unneeded]`, which keeps the check quiet and the firewall shut. GitHub's own runner services, which turn up under new `github.com` names, fall under `[runner]`: the firewall stays shut to them too, and the check warns about one instead of failing; add one elsewhere only if a job on main fails for it. The firewall steps that run before a checkout list their hosts inline; `.github/tests/unit/firewall.test.ts` fails any host there, or in an `allow` input, that the file doesn't hold.
- **Locally:** `mise run test --int` runs the workflows in act behind a proxy that lets through the same hosts, so a missing one fails before you push, and prints the line to add. Tools that ignore `HTTPS_PROXY` go around it, so the `Network` check on the pull request stays the final word.

Tools download once per run. The setup action installs them with a pinned mise, trying three times, and `ci.yml`'s first job, `Changes`, saves the mise tool cache in the run's own scope (on a pull request, only that pull request reads it), so the jobs after it restore the tools instead of downloading them again.

## Settings and policy files

| File | What it is |
| :--- | :--------- |
| `settings.toml` | Repository settings as code: `mise run lint` checks it, `scan --settings` lists drift, `setup --settings` applies it |
| `filters.yml` | The paths that mark each block changed, for `ci.yml` |
| `renovate.json5` | Dependency updates by Mend's hosted Renovate app |
| `CODEOWNERS` | Owners, and the release manager for `CHANGELOG.md` and `package.json` |
| `SECRETS.md` | The variables and secrets the workflows read |
| `egress-hosts.txt` | The hosts jobs may reach through the firewall, in groups, each with its reason |
| `SECURITY.md`, `security-insights.yml` | The security policy (reports go through the Security tab's private reporting) and its metadata |
| `ACCESSIBILITY.md` | Where the site's accessibility statement is, and how to report a barrier |
| `PULL_REQUEST_TEMPLATE.md`, `ISSUE_TEMPLATE/` | The PR and issue forms |
