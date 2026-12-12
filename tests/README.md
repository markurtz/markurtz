<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Testing Guide

`mise run test` runs every block's tests: Vitest for unit and integration tests, Playwright for browser tests, and OpenTofu's own runner for `infra/`.

## Where tests live

Tests sit beside what they test. The site's are in `apps/web/tests/`; every app, package and tool has its own `tests/` with the same folders; `infra/tests/` has them too. The tests of `.github/`, `.mise/` and the repo as a whole are here, in `tests/`, since those folders hold nothing but what GitHub and mise read.

| Block   | Unit                                             | Integration                                                                                 | End to end                                                                                                                      |
| :------ | :----------------------------------------------- | :------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------ |
| `web`   | `apps/web/tests/unit/`, `packages/*/tests/unit/` | The built site read with no browser                                                         | The built site in a browser, then Lighthouse                                                                                    |
| `api`   | Every route in memory                            | The Worker in the real Workers runtime, with KV, R2 and the rate limiter on this machine    | The client pages in a browser against that Worker; nightly, dev.markurtz.com                                                    |
| `media` | The tools in memory                              | The Studio tool as a command on a copy of the repo; gallery links through the real wrangler | By hand only (`MEDIA_E2E=1`): a sample gallery on the dev bucket, its link opened on dev.markurtz.com, then revoked and removed |
| `infra` | The files with a fake provider                   | A read-only plan against the real account                                                   | What the live domains answer                                                                                                    |
| `repo`  | `tests/unit/`                                    | The mise tasks and generators run as commands, the workflows in act, and the Markdown links | None                                                                                                                            |

## Tiers

The site's tiers in full, in `apps/web/tests/`. Each has its own folder, and the other blocks and the repo's own `tests/` use the same names.

| Tier            | Folder               | Runs with     | What it covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| :-------------- | :------------------- | :------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Unit**        | `tests/unit/`        | `test --unit` | One test file per source file (`apps/web/src/lib/html.ts` → `apps/web/tests/unit/lib/html.test.ts`; `.mise/tasks/repo/lib/act.ts` → `tests/unit/tasks/repo/lib/act.test.ts`). Runs in jsdom with Astro's server build, so components and pages render. `*.browser.test.ts` files run in Chromium instead (Vitest browser mode), for the art scripts, which measure SVG. `tests/unit/source/` holds the rules tests that read the whole source: every component and page in the site's, every test file in the repo's |
| **Integration** | `tests/integration/` | `test --int`  | The built site read with no browser: valid HTML, links and anchors, the CSP, the sitemap, feeds, link previews, held marks and media addresses. In the repo's `tests/`, the mise helpers run as real commands in a temp copy of the repo. The launch and `/dev/` builds are made once per run, with the media host on a closed port                                                                                                                                                                                  |
| **Browser**     | `tests/e2e/`         | `test --e2e`  | Playwright on `dist/` served by `astro preview`: every sitemap page in light and dark with axe, and the site's behaviors. Then Lighthouse with `apps/web/lighthouserc.json`'s budgets                                                                                                                                                                                                                                                                                                                                |
| **Helpers**     | `tests/helpers/`     |               | Shared setup: the site's own, and the repo's for files, git, workflows and tags. No test file builds its own                                                                                                                                                                                                                                                                                                                                                                                                         |

## Intent and cadence

Every test carries exactly one intent tag, and at most one cadence tag that moves it to another run. Tags usually go once on a file's `describe`; Playwright tests take them in `{ tag: "@sanity" }`. A test with no intent, or two, fails when it runs.

| Tag          | Meaning                                    | Runs at                                                                        |
| :----------- | :----------------------------------------- | :----------------------------------------------------------------------------- |
| `smoke`      | Critical paths                             | every level: the commit hook (`check`), pull requests, `main`, nightly, weekly |
| `sanity`     | Main paths and expected edge cases         | pull requests and later                                                        |
| `regression` | Deep cases and bug guards                  | `main` and later                                                               |
| `on_pr`      | Runs on pull requests, whatever its intent | pull requests and later                                                        |
| `on_main`    | Waits for `main`                           | `main` and later                                                               |
| `on_nightly` | Waits for the nightly run                  | nightly and weekly                                                             |
| `on_weekly`  | Runs only weekly                           | weekly                                                                         |

Browser tests run in Chromium through `main`, and in Chromium, Firefox and WebKit nightly and weekly.

## Running Tests

```bash
mise run test                     # every tier at sanity, as on a pull request
mise run test --unit --smoke      # what the commit hook runs
mise run test --unit --cov        # unit tests with coverage
mise run test --int --regression  # integration tests, as on main
mise run test --e2e --nightly     # browser tests in all three browsers
pnpm --dir apps/web exec vitest run tests/unit/lib/html.test.ts   # one file
INT_REUSE=1 pnpm --dir apps/web exec vitest run --project integration   # reuse the last integration builds
```

`--changed` limits any run to the tests related to files that differ from `HEAD`.

## Testing workflows

The workflows in `.github/` are tested in four layers, all without pushing. `mise run repo:test` runs them; the commit hook runs the first.

| Layer           | Where                                         | What it checks                                                                                                                                                                                                                          | When                  |
| :-------------- | :-------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------- |
| Contract rules  | `tests/unit/github/*.test.ts`                 | Each file is one rule over every workflow and action: pins, permissions, inputs, secrets, the egress firewall, gates that see every job, dry-run guards, the act skip list, thin steps and more. Each says what it checks in its header | Every run, from smoke |
| Scripts         | `tests/unit/github/scripts/`                  | The logic in `.github/scripts/`, against a fake GitHub API (`tests/helpers/github-script.ts`) or fake commands, at 100% of lines                                                                                                        | From sanity           |
| Recorded events | `tests/fixtures/events/`                      | One event per trigger a workflow runs on, as GitHub sends it, for act. A contract rule fails a trigger with no fixture, and a fixture no workflow runs on                                                                               | Read by act           |
| act             | `.mise/tasks/repo/lib/act.ts`, `.config/act/` | `repo:test --int` plans every workflow against every fixture, runs `ci.yml`'s `changes` job for real in Docker, and from `--regression` runs every stage. Never in CI, which runs the workflows themselves                              | `--int`               |

A workflow step stays thin: at most ten lines of glue around one `mise run` task or one script in `.github/scripts/`, where its logic has tests. A step that only works on GitHub carries `if: ${{ !env.ACT }}`, and a step that pushes, publishes, comments or opens an issue is skipped in a dry run (see [.github/WORKFLOWS.md](../.github/WORKFLOWS.md#dry-runs)).

act needs Docker. It runs on fake variables and secrets from `.config/act/`, never real ones, and keeps each run's output in `.cache/act/`.

What act can't prove: it is looser than GitHub about a run's shape. It accepted an empty value for a called workflow's boolean input, which GitHub refuses before the job starts, and it answers the GitHub API with nothing real, so a repository setting that blocks a call goes unseen. Contract rules cover both of those, and the workflows that only run after a merge (`main.yml`, `release.yml`, `deploy.yml`, `periodic.yml`) rest on those rules and act alone.

## Coverage

`.config/coverage.toml` holds the policy: fixed at 100% of lines, statements and functions and 95% of branches, over the site's `apps/web/src/`, the art scripts, the mise helper libraries, `packages/`, `apps/` and `tools/`. Astro components can't be measured, so each has a render test instead. A line no test can reach takes a `/* v8 ignore next -- <reason> */` comment that says why.

## Helpers

| File                                               | What it gives a test                                                                                                                         |
| :------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------- |
| `builders.ts`                                      | Valid content records (`buildPost`, `buildWork`, `buildImage`, `buildHostedEntry` …), each taking only the fields a test cares about         |
| `content.ts`, `astro-content.ts`                   | `withCollections` and `withRecords`: the site's content with some collections replaced                                                       |
| `components.ts`, `render.ts`                       | A sample of props for every component, and rendering through Astro's container                                                               |
| `pages.ts`                                         | Every page file's routes, rendered and parsed                                                                                                |
| `art-host.ts`                                      | The art scripts' pictures and a host element to draw in (browser tests)                                                                      |
| `portal.ts`                                        | The client pages opened on a stand-in for the client Worker. `apps/api/tests/helpers/portal.ts` starts the real one                          |
| `site.ts`, `build-site.ts`                         | `builtSite()`: the integration builds, read and parsed once                                                                                  |
| `e2e.ts`                                           | The browser tests' `test`, with media answered offline and outside requests failing the test; `pageTable()`, `watchCsp()`, `axeViolations()` |
| `fs.ts`, `photos.ts`                               | Temp folders, temp repos and a copy of this repo; fixture photos with camera tags                                                            |
| `env.ts`, `console.ts`, `github.ts`, `observer.ts` | Environment variables, captured output, a fake GitHub API and fake observers, each undone when its test ends                                 |
| `layout.ts`, `tags.ts`                             | The layout and tag rules, which the lint and every run check                                                                                 |
| `markup.ts`                                        | `withoutElements()`: markup with its scripts or styles taken out, read as text                                                               |

## Adding Tests

Start from [`apps/web/tests/helpers/TEMPLATE.test.ts`](../apps/web/tests/helpers/TEMPLATE.test.ts): copy it to the mirror of the file it tests. Each file has one `describe` per export or component, titles that state the behavior, arrange-act-assert, and `test.each` where only the data differs. No network, shared state or whole-page snapshots. Property tests with fast-check suit inputs that vary widely: escaping, slugs, dates and media keys.

`tests/unit/source/tests.test.ts` is the layout lint: it fails on a file outside the tiers, a unit test with no source file to mirror, a test file without the SPDX header, or content built by hand instead of by a builder.
