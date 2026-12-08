# Context
> The sources this plan rests on. Each source is a details node: a title, its info, and the facts taken from it. A line in the plan links to one fact.

## N-200 {source}: The site docs set, 23 to 24 November 2026
> Thirty documents in `docs/site/` covering product, data, engineering and design, with a decision log. Locked unless marked Default or Open.
- link: <https://github.com/markurtz/markurtz/tree/claude/project-thread-a2yak0/docs/site>
- N-201 {fact}: The stack table locks Next.js 16 App Router on Vercel, static public routes, route handlers for the API, Velite behind `src/lib/content/`, Drizzle on Postgres with PGlite in tests, R2 behind `MediaStorage` with a local driver, Resend, and Vitest, Playwright, axe and Lighthouse CI. Porting the mock's CSS is a Default. (`engineering/20-system-architecture.md` § 3 and 4)
- N-202 {fact}: Sources of truth, in order: Mark's latest message, the docs set, the mock v51 or later, the structure spec, the page finals, the November plan. (`README.md`)
- N-203 {fact}: PR 3 differs from the docs set in fourteen areas, starting with the access model, schema, rate limit and backup. (`engineering/24-build-test-deploy.md`, gap table)
- N-204 {fact}: Launch waits on every held fact, no stand-in media, self-hosted fonts, the three High findings before clients switch on, green CI with budgets, a chosen domain, and an enforced CSP. (`product/01-product-requirements.md` § 7)

## N-205 {source}: hello-agentic, branch `implementation` at `bbf04746`
> Mark's copier generator for agentic-ready repos, and its written specification in `spec/`. Release 0.6.x, still changing.
- link: <https://github.com/markurtz/hello-agentic/tree/implementation/spec>
- N-206 {fact}: The web block is a static app: Next.js 16 with `output: "export"` or Astro 7, Vitest, Playwright with axe, size-limit and Lighthouse CI, deployed to GitHub Pages under `/app/`. It has no Tailwind. (`spec/04-stack.md` § 8.2)
- N-207 {fact}: When web is the primary block, the app sits at the repo root: `src/`, `public/`, `tests/`, `e2e/` and the config files beside `package.json`. (`blocks/web/block.toml`, `[root]`)
- N-208 {fact}: The root `mise.toml` defines the verbs, each fanning out to `<block>:<verb>` tasks, and CI jobs call the verbs. (`spec/04-stack.md` § 10)
- N-209 {fact}: The core block's tools: prek, rumdl, yamlfmt, yamllint, tombi, shfmt, shellcheck, typos, jactionlint, zizmor, reuse, lychee, gitleaks, osv-scanner, trivy, syft, gitversioned and copier, all pinned through mise. (`.config/mise/conf.d/core.toml` in a render)
- N-210 {fact}: The node block pins Node LTS and pnpm with an exact catalog seven days old, formats with oxfmt and lints with oxlint, swaps to Prettier with `NODE_FORMAT`, and types with strict TypeScript. (`spec/04-stack.md` § 8.1, § 11)
- N-211 {fact}: Decisions L3.1 and L4.5 chose a static web app and GitHub Pages over a server-rendered app and Vercel, so output fits Pages and the desktop shell. (`spec/11-decisions.md`)
- N-233 {fact}: With a docs block and a web block, the Pages deploy puts the Zensical docs at the root and the web app under `/app/`. (`main.yml` in the `web-astro` example render)
- N-232 {fact}: Workflows, actions, repo settings, hooks, agent config and mise config are protected paths that need a maintainer. (`.config/agents.toml`, `[protected]`)

## N-212 {source}: ACLC plan, draft 8, 7 December 2026
> The agentic change lifecycle: one graph of nodes stored in markdown, and one cycle of plan, implement, verify at every scale. This plan follows its format.
- link: <https://claude.ai/artifact/3WC7ArZtFZez7mmsso2dAK>
- N-213 {fact}: A plan is a folder of markdown files, one per unit. Each unit has an overview, details, verification and optional examples, and every line links to what it came from with a reason.
- N-217 {fact}: Child units are planned and delivered one at a time: plan one, deliver it, then the next.

## N-218 {source}: ACLC keep/drop pass, 7 December 2026
> How ACLC, a docs-only render of hello-agentic, sorts every file into standard, source, own and generated.
- link: <https://claude.ai/artifact/XVbAfpdeToNWhrqo2tnB4D>
- N-219 {fact}: Files are classed std (from copier update), src (ACLC's product), own (the project's) or gen (generated and drift-checked). The three hook scripts stay in place.
- N-220 {fact}: The `agents:*` generator scripts move into `.agents/skills/agents/scripts/` as part of ACLC.
- N-221 {fact}: Until hello-agentic gains an `agent_layer` answer, `copier update` would overwrite ported agent paths.

## N-222 {source}: Staff review of PR 3
> The review of the November build at `e2ee8b4`.
- link: <https://github.com/markurtz/markurtz/pull/3>
- N-223 {fact}: Three High findings: the unlock rate-limit race, the database backup uploaded as an artifact on a public repo, and share links that could not be revoked.

## N-224 {source}: The site mock, v51 or later
> A 51-page static mock of the whole site, with its source.
- link: <https://claude.ai/artifact/6SuC2aV5w9VUYww69tF3iy>
- N-225 {fact}: The mock's markup, CSS and scripts are the closest thing to production code, built from one component file of string templates. (source in the project library, `site-mock/`)
- N-234 {fact}: The mock is generated by `site-mock/scripts/build.mjs` from `content/site.mjs` and `src/components.mjs`. Every link is relative to its page, held facts are marked `⟦guess⟧` or `[confirm …]`, and all behaviour is one progressive-enhancement script, `assets/site.js`. (`site-mock/src/html.mjs`, `scripts/build.mjs`)

## N-226 {source}: Final imagery
> The approved monogram, icons and Build Six page art.
- link: project library, `imagery/final/` and `imagery/rebuild/final/`
- N-227 {fact}: The T4 monogram and J1 icons are in `imagery/final/`, and the Build Six page art and its subject files in `imagery/rebuild/final/`.

## N-228 {source}: PR 2, repo standards
> Adapted template-apache2.0 to a Next.js site in November.
- link: <https://github.com/markurtz/markurtz/pull/2>
- N-229 {fact}: Code stays Apache-2.0 and Mark's writing and photos are all rights reserved. Linting was ESLint and Prettier.

## N-230 {source}: Mark Kurtz Site Structure
> The structure spec that came before the docs set.
- link: <https://claude.ai/artifact/2dbCzAfg9d8ThzkqsXWx9k>
- N-231 {fact}: Its client-area section predates link-only access and is superseded by the docs set.
