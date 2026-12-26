<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Testing Guide

`mise run test` runs every block's tests: Vitest for unit and integration tests, Playwright for browser tests, and OpenTofu's own runner for `infra/`.

## Where tests live

Tests sit beside what they test. Each app, package and tool has its own `tests/` with the same tier folders, and so do `infra/`, `.github/` (the workflows) and `.mise/` (the mise tasks). This folder, `tests/` at the root, holds only the tests that need two projects at once: the client Worker in the Workers runtime with the site's build, and the client pages in a browser against that Worker. It is a project of its own, with its own `package.json` and tasks.

| Block      | Folder                | Unit                                                | Integration                                                                                | End to end                                                                                                                                                                                                                                                                                                                                                                                          |
| :--------- | :-------------------- | :-------------------------------------------------- | :----------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `web`      | `apps/web/tests/`     | The site's files                                    | The built site read with no browser                                                        | The built site in a browser, then Lighthouse                                                                                                                                                                                                                                                                                                                                                        |
| `api`      | `apps/api/tests/`     | Every route in memory                               | None of its own                                                                            | None of its own                                                                                                                                                                                                                                                                                                                                                                                     |
| `tests`    | `tests/`              | None                                                | The Worker in the Workers runtime, with KV, R2 and the rate limiter, beside the built site | The client pages in a browser against that Worker, at phone sizes too; embeds' headers and framing; nightly, dev.markurtz.com                                                                                                                                                                                                                                                                       |
| `manage`   | `tools/manage/tests/` | The tools in memory                                 | The jobs on a copy of the repo; gallery links through the real wrangler                    | The panel in Chromium on a copy of the site in its own dev server, in CI too: the way in and Details (`site`), the forms (`fields`), typing across reloads (`reload`), the page's structure (`structure`), and a draft of every kind built (`drafts`). By hand only (`MANAGE_E2E=1`): a sample gallery on the dev bucket, its link opened on dev.markurtz.com, then revoked and removed (`gallery`) |
| `infra`    | `infra/tests/`        | The files with a fake provider, and the plan check  | A read-only plan against the real account                                                  | What the live domains answer                                                                                                                                                                                                                                                                                                                                                                        |
| `packages` | `packages/*/tests/`   | Each package                                        | None                                                                                       | None                                                                                                                                                                                                                                                                                                                                                                                                |
| `repo`     | `.github/tests/`      | The workflow rules and the `.github/scripts` tests  | The release script; the workflows in act                                                   | None                                                                                                                                                                                                                                                                                                                                                                                                |
| `repo`     | `.mise/tests/`        | The mise helpers, and the rules over the whole repo | The mise tasks and generators run as commands, and the Markdown links                      | None                                                                                                                                                                                                                                                                                                                                                                                                |

What every project's tests share, such as the tags, the fake network, temp folders and the Vitest config each project calls, is the package [`packages/testing/`](../packages/testing/), imported as `@markurtz/testing/<name>`. Nothing reaches into another project's `tests/` but the joined tests, which use the site's and the Worker's helpers.

## Tiers

The site's tiers in full, in `apps/web/tests/`. Each has its own folder, and every other `tests/` uses the same names.

| Tier            | Folder               | Runs with     | What it covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| :-------------- | :------------------- | :------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Unit**        | `tests/unit/`        | `test --unit` | One test file per source file (`apps/web/src/lib/html.ts` → `apps/web/tests/unit/lib/html.test.ts`; `.mise/tasks/repo/lib/act.ts` → `.mise/tests/unit/repo/lib/act.test.ts`). Runs in jsdom with Astro's server build, so components and pages render. `*.browser.test.ts` files run in Chromium instead (Vitest browser mode), for the art scripts, which measure SVG. `tests/unit/source/` holds the rules tests that read the whole source: every component and page in the site's; the repo's are in `.mise/tests/unit/rules/` |
| **Integration** | `tests/integration/` | `test --int`  | The built site read with no browser: valid HTML, links and anchors, the CSP, the sitemap, feeds, link previews, held marks and media addresses. In `.mise/tests/`, the mise helpers run as real commands in a temp copy of the repo. The launch and `dev.markurtz.com` builds are made once per run, with the media host on a closed port                                                                                                                                                                                          |
| **Browser**     | `tests/e2e/`         | `test --e2e`  | Playwright on `dist/` served by `astro preview`: every sitemap page in light and dark with axe, and the site's behaviors. Then Lighthouse with `apps/web/lighthouserc.json`'s budgets                                                                                                                                                                                                                                                                                                                                              |
| **Helpers**     | `tests/helpers/`     |               | Setup for that folder's tests; what every project shares is in `packages/testing/`. No test file builds its own                                                                                                                                                                                                                                                                                                                                                                                                                    |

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

Browser tests run in Chromium through `main`, and in Chromium, Firefox and WebKit nightly and weekly. The Site manager's end-to-end tests run in Chromium only, and reach no host but this machine. Its tests never read the R2 keys in `.env`: `tools/manage/vitest.config.ts` sets `MANAGE_DRIVER` empty, so every test uses the local media host, and only the client galleries' end-to-end test, run by hand, asks for R2 itself.

## Running Tests

```bash
mise run test                     # every block, every tier at sanity, as on a pull request
mise run test --block web         # one block: web, api, tests, manage, infra, packages or repo
mise run test --unit --smoke      # what the commit hook runs
mise run test --unit --cov        # unit tests with coverage
mise run test --int --regression  # integration tests, as on main
mise run test --e2e --nightly     # browser tests in all three browsers
pnpm --dir apps/web exec vitest run tests/unit/lib/html.test.ts   # one file
INT_REUSE=1 pnpm --dir apps/web exec vitest run --project integration   # reuse the last integration builds
```

Inside a project's folder, `mise run test` runs that project's alone. `--changed` limits any run to the tests related to files that differ from `HEAD`.

## Testing workflows

The workflows in `.github/` are tested in four layers, all without pushing. `mise run test --block repo` runs them; the commit hook runs the first.

| Layer           | Where                                         | What it checks                                                                                                                                                                                                                          | When                  |
| :-------------- | :-------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------- |
| Contract rules  | `.github/tests/unit/*.test.ts`                | Each file is one rule over every workflow and action: pins, permissions, inputs, secrets, the egress firewall, gates that see every job, dry-run guards, the act skip list, thin steps and more. Each says what it checks in its header | Every run, from smoke |
| Scripts         | `.github/tests/unit/scripts/`                 | The logic in `.github/scripts/`, against a fake GitHub API (`.github/tests/helpers/github-script.ts`) or fake commands, at 100% of lines                                                                                                | From sanity           |
| Recorded events | `.github/tests/fixtures/events/`              | One event per trigger a workflow runs on, as GitHub sends it, for act. A contract rule fails a trigger with no fixture, and a fixture no workflow runs on                                                                               | Read by act           |
| act             | `.mise/tasks/repo/lib/act.ts`, `.config/act/` | `test --int --block repo` plans every workflow against every fixture, runs `ci.yml`'s `changes` job for real in Docker, and from `--regression` runs every stage. Never in CI, which runs the workflows themselves                      | `--int`               |

A workflow step stays thin: at most ten lines of glue around one `mise run` task or one script in `.github/scripts/`, where its logic has tests. A step that only works on GitHub carries `if: ${{ !env.ACT }}`, and a step that pushes, publishes, comments or opens an issue is skipped in a dry run (see [.github/WORKFLOWS.md](../.github/WORKFLOWS.md#dry-runs)).

act needs Docker. It runs on fake variables and secrets from `.config/act/`, never real ones, and keeps each run's output in `.cache/act/`.

What act can't prove: it is looser than GitHub about a run's shape. It accepted an empty value for a called workflow's boolean input, which GitHub refuses before the job starts, and it answers the GitHub API with nothing real, so a repository setting that blocks a call goes unseen. Contract rules cover both of those, and the workflows that only run after a merge (`main.yml`, `release.yml`, `deploy.yml`, `periodic.yml`) rest on those rules and act alone.

## Coverage

`.config/coverage.toml` holds each project's bar: the share of its lines, statements, functions and branches its unit tests must reach, set by hand. Each project checks its own code against its own bar with `test --unit --cov`: its `src/` and its `.mise/lib/`, and for the repo block `.github/scripts/` and the root's mise helpers. Astro components can't be measured, so each has a render test instead. A line no test can reach takes a `/* v8 ignore next -- <reason> */` comment that says why.

## Helpers

What every project's tests share, in [`packages/testing/src/`](../packages/testing/src/):

| File                                      | What it gives a test                                                                              |
| :---------------------------------------- | :------------------------------------------------------------------------------------------------ |
| `package-config.ts`                       | The Vitest config each project's `vitest.config.ts` calls: its projects, tags, setup and coverage |
| `setup-node.ts`, `tags.ts`                | The fake network every test runs behind, a git identity, and the tag rule every run checks        |
| `setup-live.ts`                           | The same setup without the fake network, for tests that reach R2 or a deployed Worker             |
| `fs.ts`, `shell.ts`                       | Temp folders, temp repos and a copy of this repo; a bash task run as mise runs it, with fakes     |
| `env.ts`, `console.ts`, `git-identity.ts` | Environment variables and captured output, each undone when its test ends                         |
| `repo-root.ts`                            | Setup that starts each test file in the repo's root, for the Site manager                         |

The site's own, in `apps/web/tests/helpers/`:

| File                             | What it gives a test                                                                                                                         |
| :------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------- |
| `builders.ts`                    | Valid content records (`buildPost`, `buildWork`, `buildImage`, `buildHostedEntry` …), each taking only the fields a test cares about         |
| `content.ts`, `astro-content.ts` | `withCollections` and `withRecords`: the site's content with some collections replaced                                                       |
| `components.ts`, `render.ts`     | A sample of props for every component, and rendering through Astro's container                                                               |
| `pages.ts`                       | Every page file's routes, rendered and parsed                                                                                                |
| `art-host.ts`                    | The art scripts' pictures and a host element to draw in (browser tests)                                                                      |
| `portal.ts`                      | The client pages opened on a stand-in for the client Worker. The joined tests' `tests/helpers/portal.ts` starts the real one                 |
| `site.ts`, `build-site.ts`       | `builtSite()`: the integration builds, read and parsed once                                                                                  |
| `e2e.ts`                         | The browser tests' `test`, with media answered offline and outside requests failing the test; `pageTable()`, `watchCsp()`, `axeViolations()` |
| `observer.ts`, `markup.ts`       | Fake observers; `withoutElements()`, markup with its scripts or styles taken out                                                             |
| `setup.ts`, `jsdom-ssr.ts`       | The unit and integration setup (matchers, interface strings, an empty page after each test), and jsdom with modules built as for the server  |
| `browser-setup.ts`               | The browser project's setup: tag checks and an empty page, with no network                                                                   |
| `page.ts`                        | The parts of a built page that the browser scripts read                                                                                      |
| `headers.ts`                     | The headers `_headers` gives one path, worked out as Cloudflare's static assets do                                                           |
| `places.ts`, `tags.ts`           | Places and photo tags for a few albums, for one test, as the upload and tag tools write them                                                 |
| `hdr.ts`                         | A fixture album whose first photo is HDR, since the site's own photos are all SDR so far                                                     |
| `page-sample.ts`                 | A sample media record and page layout (a section, words, a note and a place), for the tests of a page's timeline, blocks and toolbar         |

The joined tests' own, in `tests/helpers/`:

| File            | What it gives a test                                                                                        |
| :-------------- | :---------------------------------------------------------------------------------------------------------- |
| `portal.ts`     | The real client Worker, started on this machine                                                             |
| `e2e.ts`        | The browser tests' `test` with that portal running, a wedding of 36 pictures in its bucket and links minted |
| `build-site.ts` | The integration project's setup: the built site whose share page the Worker rewrites                        |

The workflows' tests have a fake GitHub API and the workflows read as data in `.github/tests/helpers/`; the mise tests have the layout rules in `.mise/tests/helpers/layout.ts`.

## Adding Tests

Start from [`apps/web/tests/helpers/TEMPLATE.test.ts`](../apps/web/tests/helpers/TEMPLATE.test.ts): copy it to the mirror of the file it tests. Each file has one `describe` per export or component, titles that state the behavior, arrange-act-assert, and `test.each` where only the data differs. No network, shared state or whole-page snapshots. Property tests with fast-check suit inputs that vary widely: escaping, slugs, dates and media keys.

`.mise/tests/unit/rules/tests.test.ts` is the layout lint: it fails on a file outside the tiers, a unit test with no source file to mirror, a test file without the SPDX header, or content built by hand instead of by a builder.
