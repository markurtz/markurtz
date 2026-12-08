<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Developing `markurtz`

This guide is for working on markurtz itself: setting up a checkout, the commands you run every day, how the repository is laid out, and how tests, docs and releases work. How to get a change accepted is in [CONTRIBUTING.md](.github/CONTRIBUTING.md); agents also read [AGENTS.md](AGENTS.md), which lists the same commands in short form.

## Prerequisites

Every tool this repository uses is pinned and installed by [mise](https://mise.jdx.dev), so laptops, the dev container, cloud agents and CI run the same versions through the same commands. You install only [Git](https://git-scm.com/) and mise ([installation guide](https://mise.jdx.dev/getting-started.html), then [activate it in your shell](https://mise.jdx.dev/getting-started.html#activate-mise)).

<!-- >>> hello-agentic:prereqs -->
- **Linux:** primary CI platform (every pull request).
- **macOS:** supported locally and tested in CI on `nightly` runs and pull requests labelled `ci:full-os` or `ci:full`.
- **Windows:** tested in CI on `nightly` and `ci:full-os` language matrices; local shell tasks require [WSL 2](https://learn.microsoft.com/windows/wsl/) or the dev container.
- **Bare containers:** a bare Debian or Ubuntu container also needs `apt-get install -y git curl ca-certificates` first.
<!-- <<< hello-agentic:prereqs -->

## Setup

### Local

```bash
git clone https://github.com/markurtz/markurtz.git
cd markurtz
mise trust          # allow this repository's .config/mise/config.toml
mise run setup      # install the pinned tools and the git hooks; never prompts
mise run check      # the local gate: it should pass on a fresh clone
mise run build      # build from source and verify the packaged artifacts
```

Required SDKs and tools are pinned in `.config/mise/conf.d/` (checksum-locked in `.config/mise/mise.lock`), and library dependencies are pinned in each ecosystem's lockfile.

> [!TIP]
> **Local environment variables**: copy `.env.example` to `.env` (it is gitignored) to set optional switches such as `CHANGED_ONLY=1`. mise loads `.env` for every task. The keys are listed under [Environment](#environment).

### Dev Container

Open the folder in an editor with Dev Containers support, such as [VS Code](https://code.visualstudio.com/docs/devcontainers/containers) or [GitHub Codespaces](https://github.com/features/codespaces), and choose "Reopen in Container". The container installs mise and runs `mise run setup`. It needs [Docker](https://www.docker.com/products/docker-desktop/) or another container runtime.

### Cloud Agents

Cloud agent sandboxes run the same `mise run setup`; [AGENTS.md](AGENTS.md) has the one-line bootstrap for a sandbox without mise.

## Everyday Verbs

All commands are mise tasks. Root verbs fan out to every enabled block that implements them, so `mise run lint` runs `core:lint` and every other block's lint. Run one block's task with `mise run <block>:<verb>`, and list everything with `mise tasks`. Pass file paths to limit a run, such as `mise run format README.md`.

<!-- >>> hello-agentic:verbs -->
| Command | Description | Implemented by |
| :------ | :---------- | :------------- |
| `mise run build` | Build artifacts and run package checks | `oci:build`, `web:build` |
| `mise run check` | Format check, lint, types, unit tests, and derived files up to date | - |
| `mise run compat` | API and minimum-version compatibility | - |
| `mise run cov` | Coverage reports (lcov and Markdown) | `web:cov` |
| `mise run docs` | Build API reference for each block | `web:docs` |
| `mise run example` | Run one example from examples/manifest.toml, starting its services first | - |
| `mise run format` | Rewrite files (--check only reports) | `core:format`, `oci:format`, `node:format` |
| `mise run gen` | Regenerate derived files (AGENTS.md, CODEOWNERS, dependency config, labels, ...) | - |
| `mise run lint` | Static checks that do not need types | `core:lint`, `oci:lint`, `node:lint` |
| `mise run media` | Prepare photos and films: resize, encode, upload (MEDIA_DRIVER local or r2) and record them in media.yaml | - |
| `mise run security` | Secret, dependency, config and license scans | `core:security`, `oci:security`, `node:security` |
| `mise run setup` | Install tools, dependencies and git hooks. Never prompts | `core:setup`, `node:setup` |
| `mise run test-docs` | Code samples in the docs | - |
| `mise run test-e2e` | End-to-end tests against built artifacts | `core:test-e2e`, `oci:test-e2e`, `web:test-e2e` |
| `mise run test-examples` | Run every example (end-to-end tier and weekly); --network adds the ones that need it | - |
| `mise run test-int` | Integration tests | `core:test-int` |
| `mise run test-unit` | Unit tests | `web:test-unit` |
| `mise run tokens` | Regenerate src/styles/tokens.css from design/tokens.json (--check only reports) | - |
| `mise run types` | Type checking | `web:types` |
<!-- <<< hello-agentic:verbs -->

## Repository Layout

The repository is composed of **blocks**: each block owns a folder, its tool pins in `.config/mise/conf.d/<block>.toml`, and its tasks (`<block>:<verb>`). The enabled blocks are listed in `.config/blocks.toml`; turn one on or off with `mise run hello-agentic:blocks`.

<!-- >>> hello-agentic:layout -->
| Block | Folder | What it is |
| :---- | :----- | :--------- |
| `core` | `.` | Community and policy files, repo tooling, workflows and the derived-file tasks |
| `oci` | `.` | Container image on Docker Hardened Images: hadolint, dclint, trivy, container-structure-test and GHCR publishing |
| `node` | `.` | Root pnpm workspace for the JavaScript packages: Node and pnpm pins, catalogs, oxlint and oxfmt |
| `web` | `.` | Static web app (Next.js or Astro) in strict TypeScript: Vitest and Testing Library, Playwright with axe, size-limit, Lighthouse CI and TypeDoc, deployed to GitHub Pages under /app/ |
<!-- <<< hello-agentic:layout -->

Key locations:

- `.config/mise/config.toml`: settings, `[env]` and the verb registry.
- `.config/mise/tasks/<block>/`: file tasks, such as `.config/mise/tasks/core/lint`.
- `.config/`: tool configuration (`rumdl.toml`, `yamllint.yaml`, `typos.toml`, `gitleaks.toml`, ...) and the inputs of the generated files (`blocks.toml`, `agents.toml`, `community.toml`, `readme.toml`).
- `.github/`: workflows, issue forms, the PR template, `CODEOWNERS` and the Renovate config.

## Environment

<!-- >>> hello-agentic:env -->
mise loads `.env` (copy `.env.example`); uncomment only the keys you want to override.

| Key | What it does |
| :-- | :----------- |
| `CHANGED_ONLY` | 1 limits per-file formatters and linters to files changed since CHANGED_BASE (type checks stay whole-project). |
| `CHANGED_BASE` | Base ref for CHANGED_ONLY. |
| `SECURITY_LICENSE_STRICT` | 1 fails node:security on non-allowlisted dependency licenses. |
| `SECURITY_OFFLINE` | 1 skips mise audit, osv-scanner and trivy, and runs zizmor offline. |
| `LINKS_OFFLINE` | 1 makes the link check skip remote links. |
| `GH_TOKEN` | GitHub token for zizmor's online audits and the gh CLI (read-only is enough). |
| `OCI_IMAGE` | Image name for oci:build and oci:test-e2e. |
| `OCI_PLATFORMS` | Platforms oci:build targets; multi-platform builds need the containerd image store. |
| `IMAGE_TAG` | Published image tag or @sha256: digest for compose.yaml and compose.deploy.yaml (pin a release tag or digest in prod). |
| `WEB_BASE_PATH` | URL subpath the site is served from; web:build defaults to /markurtz/ (GitHub Pages, N-118). Set / once the domain is live. |
| `SITE_URL` | The site's public address with a trailing slash: canonical links, feeds, og tags and the sitemap. |
| `PUBLIC_MEDIA_BASE` | Where photos and films are served from (the R2 public bucket URL, with a trailing slash); unset serves public/media. |
| `PUBLIC_API_URL` | The API's address (Cloud Run service URL); unset leaves the contact form saying it is not connected. |
| `PUBLIC_TURNSTILE_SITE_KEY` | Cloudflare Turnstile site key for the contact form; unset skips the spam widget. |
| `SITE_LAUNCH` | 1 makes web:build fail on any held fact or stand-in (the launch build, N-120). |
| `WEB_E2E_SKIP_BUILD` | 1 makes web:test-e2e reuse an existing out/ bundle without running web:build first. |
| `MEDIA_DRIVER` | Where `media prepare` stores photos: local (public/media) or r2. |
| `R2_ACCOUNT_ID` | Cloudflare account ID that owns the R2 bucket. |
| `R2_BUCKET` | R2 bucket name. |
| `R2_ACCESS_KEY_ID` | R2 API token's access key ID (Object Read and Write on this bucket only). |
| `R2_SECRET_ACCESS_KEY` | R2 API token's secret access key. |
| `PORT` | Port the API listens on. |
| `SITE_ORIGIN` | The one browser origin allowed to call the API; defaults to SITE_URL's origin. |
| `CONTENT_DIR` | Folder of content YAML the API reads for oEmbed. |
| `EMAIL_DRIVER` | console prints messages, resend sends them (needs the keys below). |
| `RESEND_API_KEY` | Resend API key (in production it comes from Google Secret Manager as resend-api-key). |
| `CONTACT_TO` | Inbox that receives contact messages. |
| `CONTACT_FROM` | Sender address on a domain verified in Resend. |
| `SPAM_DRIVER` | test accepts the token "pass", off skips the check, turnstile verifies with Cloudflare. |
| `TURNSTILE_SECRET` | Turnstile secret key (in production it comes from Google Secret Manager as turnstile-secret). |
| `GCP_PROJECT` | Google Cloud project ID. |
| `GCP_REGION` | Cloud Run and Artifact Registry region. |
| `API_SERVICE` | Cloud Run service name. |
| `GCP_ARTIFACT_REPO` | Artifact Registry repository name. |
<!-- <<< hello-agentic:env -->

`.config/mise/config.toml` enables top-level `redactions` for credential-shaped keys (`*_TOKEN`, `*_SECRET`, `*_KEY`, `*_PASSWORD`, `DATABASE_URL`) so values loaded from `.env` are masked in `mise run` task output while boolean switches stay readable.

## Quality Checks

- **Formatting:** [rumdl](https://rumdl.dev) for Markdown, [yamlfmt](https://github.com/google/yamlfmt) for YAML, [tombi](https://tombi-toml.github.io/tombi/) for TOML, [oxfmt](https://oxc.rs/docs/guide/usage/formatter) for JSON/JSONC/JSON5 and [shfmt](https://github.com/mvdan/sh) for shell, plus each block's own formatter. `mise run format` rewrites files; `mise run format --check` only reports.
- **Linting:** rumdl, [yamllint](https://yamllint.readthedocs.io/), tombi, [ShellCheck](https://www.shellcheck.net/), [typos](https://github.com/crate-ci/typos), [jactionlint](https://github.com/jdx/jactionlint), [reuse](https://reuse.software) for SPDX headers and [lychee](https://lychee.cli.rs) for links (local links offline on every `mise run lint`; external links weekly in CI, or with `mise run core:test-int`).
- **Security:** [gitleaks](https://github.com/gitleaks/gitleaks), [osv-scanner](https://google.github.io/osv-scanner/), [trivy](https://trivy.dev/) and [zizmor](https://docs.zizmor.sh/) through `mise run security`. Set `SECURITY_OFFLINE=1` to skip the scanners that need the network.

## Testing

| Suite | Command | What it covers |
| :---- | :------ | :------------- |
| Unit | `mise run test-unit` | Isolated tests of single modules or functions |
| Integration | `mise run test-int` | Interactions between modules |
| End-to-end | `mise run test-e2e` | Built artifacts and runnable examples |
| Coverage | `mise run cov` | Coverage reports in lcov and Markdown |

Tests are grouped in classes, one per unit under test, and every test is tagged with one pathway, which sets how often CI runs it (`TEST_CADENCE=pr|main|nightly|weekly`):

- **`smoke`**: fast, critical-path checks. Run on every pull request (unit, integration, and end-to-end).
- **`sanity`**: detailed tests of core behavior and expected edge cases. Unit and integration suites run on every pull request (`TEST_CADENCE=pr`); end-to-end browser tests run on `main`.
- **`regression`**: deep tests and past bugs. Unit and integration suites run on `main`, `nightly`, and `weekly`; tests tagged `on_nightly` or `on_weekly` are deferred to those cadences.

Running a suite without filters runs every pathway.

### Examples

`examples/manifest.toml` lists every example under `examples/`, with its surfaces, services and whether it needs the network. `mise run example <topic>` runs one (`--surface` picks a leg) and `mise run test-examples` runs them all; `mise run test-e2e` includes them, and CI runs them against the built artifacts. Examples that need the network run in the weekly workflow (`mise run test-examples --network`). `examples/CONTRIBUTING.md` says what makes a good example, and `mise run gen` checks the manifest and rewrites the index in `examples/README.md`.

## Continuous Integration

The PR pipeline (`.github/workflows/pr.yml`, with its stages in `ci.yml`) runs the same verbs as your machine, so `mise run check` passing locally means the quality stage passes. The `main` ruleset requires `ci-ok` (covering every job in `pr.yml` and `ci.yml`) and `pr | hygiene` (from `.github/workflows/pr-hygiene.yml`, so title and PR body edits turn green without restarting CI). The targets: lint feedback within 5 minutes, and `ci-ok` within 15 minutes for a typical pull request with warm caches; a job that pushes past them is worth splitting or caching. Each job runs these commands:

<!-- >>> hello-agentic:ci -->
| Workflow | Job | Commands |
| :------- | :-- | :------- |
| `agents-verify.yml` | agent-ready \| verify | `mise run agents:verify` |
| `ci.yml` | quality \| core | `mise run core:format --check`, `mise run core:lint` |
| `ci.yml` | security \| core | `mise run core:security`, `mise run repo:lock-actions` |
| `ci.yml` | derived files \| core | `mise run gen --check` |
| `ci.yml` | quality \| oci | `mise run oci:format --check`, `mise run oci:lint` |
| `ci.yml` | quality \| node | `mise run node:format --check`, `mise run node:lint`, `mise run node:security` |
| `ci.yml` | types \| web | `mise run web:types`, `mise run api:types` |
| `ci.yml` | test-unit \| web | `mise run web:test-unit`, `mise run api:test-unit` |
| `ci.yml` | coverage \| web | `mise run web:cov` |
| `ci.yml` | build \| oci | `mise run oci:test-e2e`, `mise run oci:security` |
| `ci.yml` | build \| web | `mise run web:build`, `mise run api:build` |
| `ci.yml` | test-e2e \| web | `mise run web:test-e2e` |
| `deploy.yml` | deploy \| pages | `mise run web:build` |
| `deploy.yml` | deploy \| cloud run | `mise run api:deploy` |
| `nightly.yml` | coverage \| baseline | `mise run core:coverage-baseline`, `mise run repo:pr` |
| `release-manual.yml` | release \| tag | `mise run release:verify` |
| `release-pr.yml` | release \| pr | `mise run release:pr` |
| `release.yml` | release \| verify | `mise run release:verify` |
| `release.yml` | release \| build | `mise run release:build` |
| `release.yml` | release \| GitHub | `mise run release:publish` |
| `security.yml` | security \| core (full history) | `mise run core:security` |
| `weekly.yml` | links \| full check | `mise run core:test-int` |
| `weekly.yml` | weekly \| examples (network included) | `mise run test-examples` |
| `weekly.yml` | weekly \| tests (on_weekly included) | `mise run web:test-unit` |
| `weekly.yml` | settings \| drift | `mise run repo:apply --check` |
<!-- <<< hello-agentic:ci -->

## Dependency Policy

- **Updates:** Renovate runs as a workflow in this repository (`dependencies.yml`, with the bots app token) and opens grouped pull requests every Monday from `.github/renovate.json5`: one group per package manager for minor and patch updates, a `toolchain` group for Actions, images and the mise pins in `.config/mise/conf.d/`, and one pull request per major update. A release must be 7 days old first (14 for a major), so a bad release has time to be pulled. Development dependencies and image digests merge themselves once `ci-ok` passes; Actions and runtime dependencies wait for a person. The Dependency Dashboard issue lists what is pending, and ticking a box there runs Renovate at once.
- **Template updates** arrive the same way: Renovate's `copier` manager opens a pull request when markurtz/hello-agentic releases.
- **Security updates** are not held by the schedule or the release age: Renovate opens them as soon as GitHub or OSV publishes an advisory.
- **Emergency cooldown overrides:** Package managers enforce the 7-day release age locally as well. During an urgent advisory fix inside that window, list the advisory package temporarily in `minimumReleaseAgeExclude` inside `pnpm-workspace.yaml`.
- **New dependencies** need a reason in the pull request, a license compatible with Apache-2.0 (release builds list every third-party license in `THIRD_PARTY_LICENSES.txt`), and an active upstream. Large or unusual ones start as an issue (see [GOVERNANCE.md](GOVERNANCE.md)).
- **Vulnerabilities** in dependencies are found by `osv-scanner` on every pull request; an ignore in `.config/osv-scanner.toml` needs a reason and an expiry date.

## Git Hooks

`mise run setup` installs the git pre-commit hook (`mise run hooks:install`, which writes it with `mise generate git-pre-commit`). On each commit it runs `mise run hooks:run`: [prek](https://prek.j178.dev) with the hooks in `.pre-commit-config.yaml`. On every commit they fix file hygiene issues, format the staged files, run `mise run check:fast` and scan the staged changes for secrets. In CI, `core-quality` also runs the file-hygiene checks across the whole repository (`SKIP=format,check-fast,gitleaks prek run -c .pre-commit-config.yaml --all-files`).

## Updating from the Template

This repository was generated from [markurtz/hello-agentic](https://github.com/markurtz/hello-agentic). The answers used are recorded in `.copier-answers.yml`, and copier itself is pinned in `.config/mise/conf.d/core.toml`. Renovate's `copier` manager (`dependencies.yml`) opens a pull request when a new template release ships; to update by hand:

```bash
mise run hello-agentic:update            # latest release; conflicts stay as inline markers
mise run hello-agentic:blocks --add docs # turn a block on or off at the current version
mise run check
```

Commit or stash local changes first. Files that start with a "Managed by markurtz/hello-agentic" header come from the template; local edits to them are kept, but may conflict on update.

If this repository was created with GitHub's **Use this template**, run `mise run hello-agentic:init` once to answer the questions for your project and replace the showcase files.

## Container Image

The `Dockerfile` builds on [Docker Hardened Images](https://docs.docker.com/dhi/) from `dhi.io`: a `-dev` build stage, and the runtime stage has no shell and runs as the `nonroot` user. The build context is an allowlist (`.dockerignore`), so nothing else in the checkout reaches it.

```bash
docker login dhi.io      # once, with a Docker account
mise run oci:build       # this machine's platform; OCI_PLATFORMS=linux/amd64,linux/arm64 for both
mise run oci:test-e2e    # container-structure-test (.config/cst.yaml)
mise run oci:security    # trivy image scan
docker compose up        # compose.yaml plus compose.override.yaml, runs the image oci:build made
```

Without Docker, or without a `dhi.io` login, these tasks skip with a note, so `setup` and `check` still pass. In CI the build stage builds and tests an amd64 image on every PR (it needs `DHI_USERNAME` and `DHI_TOKEN` in the `dhi` environment, see `.github/SECRETS.md`).

## Releasing

Releases start from a tag `vX.Y.Z` on `main`:

1. Move the `[Unreleased]` entries in `CHANGELOG.md` into a `## [X.Y.Z] - YYYY-MM-DD` section, stamp `version` and `date-released` in `CITATION.cff`, run `mise run repo:gen`, and merge the pull request.
1. Run the `release-manual` workflow (Actions, then Run workflow) with the version. It checks the changelog section with `mise run release:verify` and tags `main` as the bots app. The `release-tags` ruleset lets only the bots app and admins create `v*` tags, so an admin can also push the tag by hand.

Pushing the tag starts `.github/workflows/release.yml`, which checks the tag with `mise run release:verify`, builds the assets with `mise run release:build` (every package, `THIRD_PARTY_LICENSES.txt`, the source archive, its SBOM and `SHA256SUMS`), waits for an owner's approval in the `release` environment, then publishes.

`release-pr.yml` automates release pull requests from Conventional Commits when the repository variable `RELEASE_PR_ENABLED` is `true` (kept `false` by default while `release-manual.yml` is the active release path). With it on, the release pull request is the changelog's "Unreleased" section: each merged pull request's title becomes an entry, and gitversioned stamps the version into the manifests and `CITATION.cff`.

People never edit released changelog sections, create `v*` tags outside these workflows, or publish packages from a laptop.

## Troubleshooting

- **A tool is missing or the wrong version:** run `mise install`, then `mise doctor`. Make sure mise is [activated](https://mise.jdx.dev/getting-started.html#activate-mise) in your shell, so the pinned tools come first on your `PATH`.
- **`mise run check` says a generated file is out of date:** run `mise run gen` and commit the result. Never edit a file or region marked as generated.
- **A git hook fails on commit:** run the command it names (usually `mise run format` or `mise run check:fast`), stage the fixes and commit again.
- **Link check failures:** `mise run lint` and `LINKS_OFFLINE=1 mise run core:test-int` check local links only; `mise run core:test-int` checks external links too. Fix local links; for an external one that is down, wait for the weekly run before adding it to `.config/lychee.toml`.

## Package Notes

<!-- >>> hello-agentic:packages -->
Everything lives at the root; there are no package folders.
<!-- <<< hello-agentic:packages -->
