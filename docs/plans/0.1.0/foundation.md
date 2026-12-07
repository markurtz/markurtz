# N-020 {unit}: Foundation
> The repo as a cut-down hello-agentic web render: the same paths, verbs, checks and agent layer, with only the blocks this site uses.

## Overview
**Goal**
- One command vocabulary for Mark, CI and agents: `mise run setup`, `check`, `test-e2e` and the rest. N-024
- Every file sits where a hello-agentic web render puts it, or is listed as the site's own. N-021 N-037
**Scope**
- Layout, tooling, checks, CI, repo settings and the agent layer.
- Removing the template-apache2.0 leftovers. N-038
**Out of scope**
- Hosting and deploys, which are in [Release](release.md).
**Related**
- The open question on how the template is adopted. N-004

**Figure: The blocks kept, and the verbs that run them**
![The blocks kept, and the verbs that run them](figures/foundation.svg)

## Details
### Concerns
- N-033 {concern risk}: Most of this unit edits paths the template protects: workflows, mise config, hooks and agent config. An agent should not change them without a maintainer.
  - from N-232: The template's protected paths.
  - fix: Mark's request for this plan is the maintainer's go-ahead for the first version of each file. Later changes to them go to his review.
- N-039 {concern risk}: The agent generator scripts are moving into an ACLC skill, so copying them now would copy code about to move.
  - from N-220: Where the scripts are going.
  - fix: Write AGENTS.md by hand now (N-022), and generate it after migration.

### Layout
- N-021 {statement}: The repo uses the template's web-primary root: the app at the root in `src/`, `public/`, `tests/` and `e2e/`, with `package.json`, `tsconfig.json`, `next.config.ts`, `vitest.config.ts`, `playwright.config.ts` and `lighthouserc.json` beside it. The site's own folders are `content/`, `design/`, `scripts/media/` and `docs/`.
  - why: When web is the primary block, the template puts the app at the root, so the later render lands on the same paths.
  - from N-207: The web block's root paths.
- N-038 {statement}: The template-apache2.0 leftovers go: `mkdocs.yml`, the MkDocs `docs/` pages, `Dockerfile`, `docker-compose.yml`, `examples/`, the placeholder `src/`, `scripts/` and `tests/`, and the template's `llms*.txt`. `LICENSE` and `NOTICE` stay as they are.
  - why: They describe a template, not this site, and the repo's rules forbid touching the licence files.
  - from N-228: PR 2 found the repo was an untouched template copy.

### Tooling
- N-024 {statement}: The root `mise.toml` defines the template's verbs (setup, format, lint, types, test-unit, test-int, test-e2e, build, security, check, check:fast, gen) and fans each out to `core:`, `node:` and `web:` tasks. Tools are pinned once in `.config/mise/conf.d/` and locked in `mise.lock`.
  - why: The verbs are the part of the template that migration keeps, and agents learn one set.
  - from N-208: The verb registry.
- N-025 {statement}: The core checks come over with their configs in `.config/`: prek hooks, rumdl, yamlfmt, yamllint, tombi, shfmt, shellcheck, typos, jactionlint, zizmor, reuse, lychee, gitleaks, osv-scanner and trivy.
  - why: They are the template's standard and cost nothing per page.
  - from N-209: The core block's tools.
- N-026 {decision by=planner}: JavaScript is formatted and linted by **oxfmt and oxlint**, with Prettier as the swap.
  - [x] **oxfmt and oxlint.** The template's node block. Prettier stays one switch away through `NODE_FORMAT`.
  - [ ] **ESLint and Prettier.** What PR 2 set. Off the template, and slower.
  - [ ] **Biome.** One tool, and in neither the template nor the docs set.
  - why: The template is the standard this repo moves onto, and the swap keeps the old pair available.
  - from N-210: The node block's choice and swap.
  - from N-228: PR 2's ESLint and Prettier, now superseded.
- N-027 {statement}: Node runs the template's LTS pin, pnpm keeps one lockfile with a catalog of exact versions at least seven days old, and TypeScript is strict with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.
  - why: The template's supply-chain and type rules, unchanged.
  - from N-210: Node block pins and rules.
- N-028 {statement}: Tests use Vitest with Testing Library and MSW, Playwright with axe, size-limit and Lighthouse CI, the web block's set. Tests written by an agent are marked as such.
  - why: The docs set and the template name the same tools.
  - from N-201: The docs set's test stack.
  - from N-206: The web block's test stack.

### CI, settings and agents
- N-029 {statement}: CI keeps the template's `ci.yml` (reusable), `pr.yml`, `main.yml`, `weekly.yml`, `security.yml`, `pr-hygiene.yml` and the `setup` action. Each job runs a verb, so CI and a laptop run the same commands.
  - why: The template's workflows call verbs, so they need no site-specific logic.
  - from N-208: Verbs drive CI.
- N-030 {statement}: Renovate, `.github/settings.toml`, CODEOWNERS and the security and AI policy files come over. Licensing is REUSE: code Apache-2.0, writing and photos all rights reserved.
  - why: Mark's content needs different terms from the code, as PR 2 set.
  - from N-228: PR 2's licensing split.
- N-022 {decision by=planner}: AGENTS.md is **written by hand in the template's section order, with its managed-region markers**.
  - [x] **By hand, in the template's shape.** Setup, Before you finish, Verbs, Boundaries, Conventions. Generation takes over at migration.
  - [ ] **Copy the generator scripts and generate it now.** The scripts are about to move into ACLC.
  - [ ] **Keep the current AGENTS.md.** It describes the template, not this site.
  - why: The same reader gets the same file now, and nothing is copied twice.
  - from N-220: The scripts are moving.
- N-023 {statement}: `.config/agents.toml` lists the protected paths, and the three hooks (guard, format-edited, check-before-stop) come over unchanged with `.agents/hooks.json` and `.claude/settings.json`. The skills kept are run-checks, fix-ci and write-tests.
  - why: The hooks enforce the rules in code, and those three skills fit a single-app repo.
  - from N-219: Hooks are ACLC source and keep their place.

### Left out
- N-032 {left-out}: No docs site, Python, Rust, container, API, database, desktop or examples blocks, and no agent workflows in 0.1.0. The docs stay markdown, read on GitHub.
  - from N-002: 0.1.0 has no server code beyond route handlers.

## Verification
### Fresh clone
- N-034 {check auto run=setup}: When `mise run setup` and then `mise run check` run on a fresh clone, both shall pass with no prompts.
  - scenario: Given a clean macOS or Linux machine with mise, when the two commands run, then both exit 0.
  - from N-024: The verbs.
- N-035 {check auto run=mapping}: If a tracked file is not in the N-037 mapping, then the check shall name it.
  - scenario: Given a new top-level folder, when `mise run lint` runs, then it fails and names the folder.
  - from N-021: Every file has a home.
- N-036 {check auto run=security}: `mise run security` shall pass with no secrets, no known vulnerable dependency and no workflow finding.
  - scenario: Given the branch, when the verb runs, then gitleaks, osv-scanner, trivy and zizmor report nothing.
  - from N-025: The scanners.

## Examples
### The mapping
- N-037 {example}: How each part of a hello-agentic web render maps to this repo. std comes from the template, own is the site's, gen is generated after migration, and drop is left out.
  - from N-021: The layout.
  - from N-219: The four classes.
  | Path                                         Class   Note
  | mise.toml, .config/mise/, .config/*.toml     std     core, node and web blocks only
  | .github/workflows, actions, settings.toml    std     six workflows; deploy is Vercel's
  | AGENTS.md, .claude/, .agents/hooks.json      gen     hand-written until migration
  | .agents/hooks/, .agents/skills/              std     three hooks, three skills
  | src/, public/, tests/, e2e/, *.config.ts     std     next.config.ts deviates (N-005)
  | content/, design/, scripts/media/            own     the site's content and tools
  | docs/site/, docs/plans/                      own     spec and plans, plain markdown
  | README.md                                    own     profile README with generated blocks
  | docs block, python, rust, oci, api, db       drop    not used by 0.1.0
