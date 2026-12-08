# N-020 {unit}: Foundation
> hello-agentic rendered over the repo, cut to what the site uses, and reshaped to the target stack: an Astro app at the root deployed to Pages, and a TypeScript API beside it for Cloud Run.

## Overview
**Goal**
- Start from a real hello-agentic render, so the repo begins with files that already pass the template's checks. N-105
- Cut it to the blocks the site uses, and add what the target stack needs. N-032 N-109 N-113
- One command vocabulary for Mark, CI and agents: `mise run setup`, `check`, `test-e2e` and the rest. N-024
**Scope**
- The render, the cut, the reshape, and the checks, CI and agent layer that come with them.
- Removing the template-apache2.0 leftovers. N-038
**Out of scope**
- The deploys themselves, which are in [Release](release.md).
**Related**
- The adoption decision. N-104
- The hosting decision. N-114

**Figure: Render, cut, reshape**
![Render, cut, reshape](figures/foundation.svg)

## Details
### Settled risks
- N-033 {statement}: Most of this unit touches paths the template protects: workflows, mise config, hooks and agent config. Every one of those changes reaches you as a patch file under N-121, and nothing protected is written directly.
  - why: An agent should not change them without a maintainer, and you asked for patches.
  - from N-232: The template's protected paths.
  - from N-265: Patch files you apply.
- N-118 {statement}: A project Pages site for `markurtz/markurtz` is served under `/markurtz/` until a custom domain is set. Internal links are relative (N-122), assets go through Astro's `base` set in one place, and the e2e suite runs against the sub-path build.
  - why: Hard-coded root links would break under the sub-path.
  - from N-114: The site is on Pages.
  - from N-206: The rendered web block already deploys under a sub-path.
  - from N-266: Serve under the GitHub address for now, with local paths inside the site.

### Render
- N-121 {statement}: Agents never write protected paths. Each change to one is written as a patch file in `patches/`, which git ignores, and the reply gives the one command that applies it, such as `git apply patches/0001-render-protected.patch`. You apply, review and commit it.
  - why: You asked to apply protected changes yourself, and a patch shows the exact diff.
  - from N-265: "generate a patch file and output the command I need to run".
  - from N-232: The protected paths.
- N-105 {statement}: The first commit is a plain render of hello-agentic `implementation` at `bbf04746`, size `web`, blocks `web` and `oci`, framework `astro`, Claude as the agent engine, written over the repo. Its unprotected files are committed unchanged, and its protected files arrive as the first patch, so the next commits read as a diff against the template.
  - why: A clean render first makes every later cut and change reviewable on its own.
  - from N-104: Render over the repo, then change it.
  - from N-121: Protected files come as a patch.
  - from N-206: The web block offers Astro.
- N-038 {statement}: The template-apache2.0 leftovers the render does not replace are removed: `mkdocs.yml`, the MkDocs pages, `docker-compose.yml`, the template's examples, the placeholder `src/`, `scripts/` and `tests/`, and the old `llms*.txt`. `LICENSE` and `NOTICE` stay, and `examples/` keeps an empty manifest so the template's example verbs still run.
  - why: They describe a template, not this site, and the repo's rules forbid touching the licence files.
  - from N-228: PR 2 found the repo was an untouched template copy.
- N-032 {statement}: The cut removes the demo feature and its examples, and the agent workflows other than CI-failure fixing. The GitHub Pages deploy stays. No Python, Rust, desktop, wasm, contract or docs block is rendered.
  - why: None of the cut parts serve the site, and each one is a check to keep green.
  - from N-112: 0.1.0 is a static site and a few routes.
  - from N-114: The site deploys to Pages, as rendered.
  - from N-120: No docs site.

### Reshape
- N-021 {statement}: The Astro app stays at the root as rendered: `src/`, `public/`, `tests/`, `e2e/`, `astro.config.mjs` and its configs. The site's own folders are `content/`, `design/`, `scripts/media/` and `docs/`.
  - why: The render's paths are the ones the later migration will compare against.
  - from N-207: The web block's root paths.
- N-109 {statement}: The API server is added at `apps/api/` as a pnpm workspace member with its own `api:` tasks for serve, types, test-unit and build. The rendered `Dockerfile` is changed to build the API alone, and the site is never in the image.
  - why: It is where hello-agentic's direction puts API servers, and Cloud Run runs an image.
  - from N-254: APIs shipped as images.
  - from N-114: The site is on Pages, the API on Google Cloud.
- N-113 {decision by=planner}: The API is **TypeScript on Hono, as one service on Cloud Run**.
  - [x] **TypeScript on Hono, one Cloud Run service.** Serverless and scales to zero, one language and toolchain with the site, shared Zod schemas. Hono also runs on Cloud Run functions or Workers if hosting moves.
  - [ ] **Cloud Run functions, one Node function per route.** The least to deploy for two routes, and harder to grow into the client API in 0.2.0.
  - [ ] **Python on FastAPI, on Cloud Run.** hello-agentic's api block today. A second toolchain, and the docs set's TypeScript library choices are redone.
  - why: You asked for whatever is easy on Google Cloud serverless, and one small image on Cloud Run is the easiest path that still grows into 0.2.0.
  - from N-258: "whatever we can do easily through google cloud for serverless approaches".
  - from N-201: The docs set's API choices are TypeScript libraries.
- N-024 {statement}: The root `mise.toml` keeps the template's verbs (setup, format, lint, types, test-unit, test-int, test-e2e, build, security, check, gen) and fans each out to `core:`, `node:`, `web:`, `api:` and `oci:` tasks.
  - why: The verbs are what migration keeps, and agents learn one set.
  - from N-208: The verb registry.
- N-026 {decision by=planner}: JavaScript is formatted and linted by **oxfmt and oxlint, as rendered, with Prettier as the swap**.
  - [x] **oxfmt and oxlint, as rendered.** The template's node block. Prettier stays one switch away through `NODE_FORMAT`.
  - [ ] **ESLint and Prettier.** What PR 2 set. Off the template, and slower.
  - [ ] **Biome.** One tool, and in neither the template nor the docs set.
  - why: Keeping the rendered tools means nothing to re-plumb, and the swap keeps the old pair available.
  - from N-210: The node block's choice and swap.
- N-028 {statement}: Tests use the rendered set: Vitest with Testing Library and MSW, Playwright with axe, size-limit and Lighthouse CI for the site, Vitest for the API, and container-structure-test and trivy for the API image. Tests written by an agent are marked as such.
  - why: The docs set and the template name the same tools.
  - from N-201: The docs set's test stack.
  - from N-206: The web block's test stack.

### CI, settings and agents
- N-029 {statement}: CI keeps the rendered `ci.yml`, `pr.yml`, `main.yml`, `weekly.yml`, `security.yml`, `pr-hygiene.yml`, the Pages deploy and the release workflows, and adds the API deploy in [Release](release.md).
  - why: The workflows call verbs, so only the API deploy is new.
  - from N-208: Verbs drive CI.
- N-030 {statement}: Renovate, `.github/settings.toml`, CODEOWNERS and the policy files stay as rendered. Licensing is REUSE: code Apache-2.0, writing and photos all rights reserved.
  - why: Mark's content needs different terms from the code.
  - from N-229: PR 2's licensing split.
- N-022 {statement}: AGENTS.md, the provider files and `.agents/` stay generated by the rendered `agents:gen`, from `.config/agents.toml`. Site rules go in its kept regions.
  - why: The render brings the generator, so the files stay in step with the verbs.
  - from N-219: Generated files are drift-checked.

## Verification
### Fresh clone
- N-034 {check auto run=setup}: When `mise run setup` and then `mise run check` run on a fresh clone, both shall pass with no prompts.
  - scenario: Given a clean macOS or Linux machine with mise, when the two commands run, then both exit 0.
  - from N-024: The verbs.
- N-035 {check auto run=render}: Every file the first commit writes from the template shall equal a fresh render with the recorded answers.
  - scenario: Given `.copier-answers.yml` at the first commit, when the render is repeated into an empty folder, then those files show no difference.
  - from N-105: The plain render.
- N-036 {check auto run=security}: `mise run security` shall pass with no secrets, no known vulnerable dependency and no workflow or image finding.
  - scenario: Given the branch, when the verb runs, then gitleaks, osv-scanner, trivy and zizmor report nothing.
  - from N-028: The scanners.

## Examples
### The reshape at a glance
- N-037 {example}: What happens to each part of the render.
  - from N-105: The render.
  - from N-109: The reshape.
  - from N-114: The hosting.
  | Part of the render                           Kept as   Change
  | mise.toml, .config/, .github/                patched   Pages deploy at the root, API deploy added
  | AGENTS.md, .claude/, .agents/                kept      generated; site rules in kept regions
  | src/, public/, astro.config.mjs, tests/      kept      becomes the site, built to out/ for Pages
  | Dockerfile, .config/cst.yaml                 changed   builds the API image only
  | demo feature, examples/                      cut       not used
  | docs block, Zensical                         cut       docs stay markdown on GitHub (N-120)
  | apps/api/                                    added     TypeScript API for Cloud Run, not yet in the template
  | content/, design/, scripts/media/            added     the site's content and tools
