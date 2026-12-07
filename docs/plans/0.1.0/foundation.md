# N-020 {unit}: Foundation
> hello-agentic rendered over the repo, cut to what the site uses, and reshaped to the target stack: an Astro app at the root, a TypeScript API beside it, one image.

## Overview
**Goal**
- Start from a real hello-agentic render, so the repo begins with files that already pass the template's checks. N-105
- Cut it to the blocks the site uses, and add what the target stack needs. N-032 N-109
- One command vocabulary for Mark, CI and agents: `mise run setup`, `check`, `test-e2e` and the rest. N-024
**Scope**
- The render, the cut, the reshape, and the checks, CI and agent layer that come with them.
- Removing the template-apache2.0 leftovers. N-038
**Out of scope**
- Deploys and hosting, which are in [Release](release.md).
**Related**
- The adoption decision. N-104

**Figure: Render, cut, reshape**
![Render, cut, reshape](figures/foundation.svg)

## Details
### Concerns
- N-033 {concern risk}: Most of this unit edits paths the template protects: workflows, mise config, hooks and agent config. An agent should not change them without a maintainer.
  - from N-232: The template's protected paths.
  - fix: Your request to overwrite the repo is the maintainer's go-ahead for this first pass. Later changes to those paths go to your review.

### Render
- N-105 {statement}: The first commit is a plain render of hello-agentic `implementation` at `bbf04746`, size `web`, blocks `web` and `oci`, framework `astro`, Claude as the agent engine, written over the repo. It is committed unchanged, so the next commits read as a diff against the template.
  - why: A clean render first makes every later cut and change reviewable on its own.
  - from N-104: Render over the repo, then change it.
  - from N-206: The web block offers Astro.
- N-038 {statement}: The template-apache2.0 leftovers the render does not replace are removed: `mkdocs.yml`, the MkDocs pages, `docker-compose.yml`, `examples/`, the placeholder `src/`, `scripts/` and `tests/`, and the old `llms*.txt`. `LICENSE` and `NOTICE` stay.
  - why: They describe a template, not this site, and the repo's rules forbid touching the licence files.
  - from N-228: PR 2 found the repo was an untouched template copy.
- N-032 {statement}: The cut removes the demo feature and its examples, the GitHub Pages deploy, and the agent workflows other than CI-failure fixing. No docs site, Python, Rust, desktop, wasm or contract block is rendered.
  - why: None of them serve the site, and each one is a check to keep green.
  - from N-002: 0.1.0 is a static site and a few routes.

### Reshape
- N-021 {statement}: The Astro app stays at the root as rendered: `src/`, `public/`, `tests/`, `e2e/`, `astro.config.mjs` and its configs. The site's own folders are `content/`, `design/`, `scripts/media/` and `docs/`.
  - why: The render's paths are the ones the later migration will compare against.
  - from N-207: The web block's root paths.
- N-109 {statement}: The API server is added at `apps/api/` as a pnpm workspace member with its own `api:` tasks for serve, types, test-unit and build. One root `Dockerfile` builds the Astro site and the API into one image that serves both.
  - why: It is where hello-agentic's direction puts API servers, and one image is one thing to deploy.
  - from N-254: API-wrapped server images.
  - from N-102: The recommended API language.
- N-024 {statement}: The root `mise.toml` keeps the template's verbs (setup, format, lint, types, test-unit, test-int, test-e2e, build, security, check, gen) and fans each out to `core:`, `node:`, `web:`, `api:` and `oci:` tasks.
  - why: The verbs are what migration keeps, and agents learn one set.
  - from N-208: The verb registry.
- N-026 {decision by=planner}: JavaScript is formatted and linted by **oxfmt and oxlint, as rendered, with Prettier as the swap**.
  - [x] **oxfmt and oxlint, as rendered.** The template's node block. Prettier stays one switch away through `NODE_FORMAT`.
  - [ ] **ESLint and Prettier.** What PR 2 set. Off the template, and slower.
  - [ ] **Biome.** One tool, and in neither the template nor the docs set.
  - why: Keeping the rendered tools means nothing to re-plumb, and the swap keeps the old pair available.
  - from N-210: The node block's choice and swap.
- N-028 {statement}: Tests use the rendered set: Vitest with Testing Library and MSW, Playwright with axe, size-limit and Lighthouse CI for the site, Vitest for the API, and container-structure-test and trivy for the image. Tests written by an agent are marked as such.
  - why: The docs set and the template name the same tools.
  - from N-201: The docs set's test stack.
  - from N-206: The web block's test stack.

### CI, settings and agents
- N-029 {statement}: CI keeps the rendered `ci.yml`, `pr.yml`, `main.yml`, `weekly.yml`, `security.yml`, `pr-hygiene.yml` and the release workflows, with the Pages and preview jobs replaced by the deploy in [Release](release.md).
  - why: The workflows call verbs, so they need only their deploy steps changed.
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
  | Part of the render                           Kept as   Change
  | mise.toml, .config/, .github/                kept      deploy jobs replaced, Pages removed
  | AGENTS.md, .claude/, .agents/                kept      generated; site rules in kept regions
  | src/, public/, astro.config.mjs, tests/      kept      becomes the site
  | Dockerfile, .config/cst.yaml                 changed   builds the site and the API together
  | demo feature, examples/                      cut       not used
  | docs block, Pages deploy                     cut       docs stay markdown on GitHub
  | apps/api/                                    added     TypeScript API, not yet in the template
  | content/, design/, scripts/media/            added     the site's content and tools
