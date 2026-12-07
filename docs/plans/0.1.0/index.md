# N-001 {unit size=large}: markurtz.com 0.1.0
> The first release of the personal site: hello-agentic rendered over the repo and reshaped to its target stack, then every public page from the locked docs set.

The repo is overwritten with a hello-agentic render and then changed freely, with no promise to take later copier updates. The site moves to the stack hello-agentic is heading for: an Astro static build with React islands, and a small API server that serves the built pages and its own routes as one container image. 0.1.0 is every public page from files in git, plus the contact form and oEmbed. The client area is designed in and ships in 0.2.0. Every tool runs behind a mise verb and every service behind one module. Three questions are open: scope, the API's language and hosting.

## Overview
**Goal**
- Ship every public page in the docs set, accurate, fast and accessible, from content files Mark edits. N-008 N-009
- Start from a hello-agentic render and move it to the target stack: Astro with React islands, an API server, an image. N-104 N-107
- Keep each tool and service swappable without touching page code. N-012
**Scope**
- The repo: render, cut down, reshape, and its checks, CI and agent layer. [1 Foundation](foundation.md)
- The public site and its API: content, design, art, pages, media, discovery and the server routes. [2 Public site](public-site.md)
- Release: the image, environments, deploys, version 0.1.0 and the launch gate. [3 Release](release.md)
**Out of scope**
- The client area, admin and private media, which come in 0.2.0. N-015
- Cross-posting to Dev.to and Hashnode. N-016
- Keeping the repo able to take `copier update` from hello-agentic. N-104
**Related**
- The docs set in `docs/site/`, which this plan builds and does not restate. N-200
- The earlier plan in `docs/plans/website-implementation-plan.md`, kept as history. N-010

**Figure: What 0.1.0 builds, and what waits for 0.2.0**
![What 0.1.0 builds, and what waits for 0.2.0](figures/system.svg)

## Details
### Open questions
- N-002 {question by=Mark open}: Version 0.1.0 covers **the public site, the contact form and oEmbed; the client area follows in 0.2.0**.
  - [ ] **The public site, the contact form and oEmbed; the client area follows in 0.2.0.** (recommended) Smallest release that can go live once the held facts are in. The client design stays in the docs and shapes the API and hosting now.
  - [ ] **The public site and the client area, with clients switched off in production.** One release proves the whole stack. It roughly doubles the work and needs a database, a private bucket and signing keys before 0.1.0.
  - [ ] **The foundation and a skeleton of every page.** Fastest to review, and nothing in it can go live.
  - why: It sets how much is built before you see a working site, and which accounts you must create first.
  - from N-251: The client galleries were part of the first ask, so deferring them is a real cost.
  - from N-204: Launch already waits on every held fact, so the clients do not gate going live.
  - from N-223: Clients stay off in production until the three High findings are verified anyway.
- N-102 {question by=Mark open}: The API server is written in **TypeScript, on Hono, with REST routes**.
  - [ ] **TypeScript, on Hono.** (recommended) One language and one toolchain with the web app, shared types and Zod schemas, and the docs set's Drizzle and `jose` choices still apply. Hono runs on Node, Bun or Workers.
  - [ ] **Python, on FastAPI.** hello-agentic's api block today, and the language you know best. A second toolchain, and the locked Drizzle and `jose` choices are redone in SQLModel and PyJWT.
  - [ ] **Go or Rust.** A small static binary and a tiny image. A second language for a few routes, with the least shared code.
  - why: The language is costly to change once the client API is built on it in 0.2.0, and your list allows all four.
  - from N-254: API servers in TypeScript, Python, Go or Rust, over REST, SSE, WebSockets or RPC.
  - from N-201: The docs set's API choices are TypeScript libraries.
- N-103 {question by=Mark open}: The site is hosted as **one container image on Google Cloud Run, behind Cloudflare**.
  - [ ] **One image on Cloud Run, behind Cloudflare.** (recommended) The API serves the static build and its routes from one image, scales to zero within the free tier, and Cloudflare caches the static pages at the edge. Previews are tagged revisions.
  - [ ] **Static build on Cloudflare Pages, and the API image on Cloud Run.** The fastest static delivery and no cold start on pages. Two deploys, and the `/s/` share heads in 0.2.0 need routing across them.
  - [ ] **One image on a small VPS or Fly.io.** No cold starts and full control, for a few dollars a month and a machine to patch.
  - why: Vercel no longer fits an API-wrapped image, so hosting is open again, and it sets cost and Mark's accounts.
  - from N-254: Web deployments as static bundles or API-wrapped server images, and APIs as images.
  - from N-201: Cloudflare already holds DNS and R2 in the docs set.

### Concerns
- N-005 {concern risk}: hello-agentic does not yet render a TypeScript API, the Astro island mode or an API-wrapped web image. This repo builds them by hand ahead of the generator.
  - from N-254: These are where hello-agentic is heading, not what it renders today.
  - from N-206: Today's web block is a static Next.js or Astro build on GitHub Pages.
  - fix: Lay each one out where the direction says it will live (`apps/api/`, one Dockerfile at the root), and note them for the manual migration later.
- N-006 {concern missing}: Going live waits on about 45 held facts and Mark's own photos, so 0.1.0 can reach a preview but not the domain until they are in.
  - from N-204: Launch criteria 1 and 2.
  - fix: Build with held markers, and keep `content:check-held` in the production build so nothing guessed ships.
- N-108 {concern risk}: The docs set locks Next.js on Vercel and Velite. Moving to Astro and an image changes those lines, so the docs set must change with it.
  - from N-201: The locked stack.
  - from N-104: The new direction.
  - fix: The first build commit updates `engineering/20` and `24` and adds the change to the decision log, as the docs set requires.

### Foundations
- N-104 {decision by=Mark}: The repo is **overwritten with a hello-agentic render, then changed freely, with no promise of copier updates**.
  - [x] **Render over the repo, then change it freely.** Start from the generator's real files, cut what the site does not use, add the target stack. Migration later is by hand.
  - [ ] **Copy the paths, verbs and agent layer by hand.** The first draft's pick. More hand work and more drift from the real render.
  - [ ] **Keep the PR 2 layout, and convert later.** Least work now, and the most to redo.
  - why: You chose it, and it starts from files that already pass the template's checks.
  - from N-254: "overwrite the current repo with a setup from hello-agentic, then ... update it".
  - from N-254: "We do not need to worry about it being forward / backward compatible for future copier updates".
- N-107 {statement}: The site follows hello-agentic's direction for web clients: React and TypeScript, an Astro static build with React islands for the public pages, and an Astro shell with a React and TanStack Router island for the client area in 0.2.0.
  - why: It is the stack the template is converging on, and static pages with islands are what the docs set's rendering modes already describe.
  - from N-254: Rendering modes: static Astro, Vite SPA, or Astro with a React and TanStack island.
  - from N-201: Public pages static, client pages a static shell that fetches with a token.
- N-008 {statement}: When sources disagree, the order in the docs set holds: Mark's latest word, then the docs set, then the mock, then the structure spec, then the page finals.
  - why: Several sources overlap, and the agent building each page needs one rule.
  - from N-202: The docs set's own order of truth.
- N-009 {statement}: The work runs in four steps on `feat/0.1.0-impl`: bring in the docs set from PR 4, then Foundation, then Public site, then Release. Each child unit is planned, built and checked before the next starts.
  - why: The docs set is the spec every later step cites, and the foundation's checks gate everything after it.
  - from N-217: One child at a time: plan it, deliver it, then the next.
  - from N-253: Mark made the branch for this work.
- N-010 {decision by=planner}: PR 3 is used as **a parts bin: modules are ported by hand where they still fit**.
  - [x] **A parts bin: port modules by hand where they fit.** The feed, the README generator and the media tool carry over. Access, schema, routes and the Next.js pages do not.
  - [ ] **Rebase PR 3 and change it in place.** Keeps history, and keeps Next.js and the passcode model.
  - [ ] **Start clean and ignore PR 3.** Rewrites working code for no gain.
  - why: PR 3 predates most decisions, and its gap table shows which parts are still right.
  - from N-203: The fourteen-row gap between PR 3 and the docs set.
  - from N-223: The access code carries the three High findings.
- N-011 {statement}: PR 2 and PR 3 are superseded by this branch. They stay open for reference and are closed when 0.1.0 merges.
  - why: Closing them is Mark's call, and they hold review history.
  - from N-228: PR 2 adapted the older template-apache2.0.
- N-012 {statement}: Every command is a mise verb, and every outside service sits behind one module: content, database, storage, email, spam check and hosting. Swapping a tool or a provider changes that verb or that module only.
  - why: Tooling will change, and the verbs are what the later migration keeps.
  - from N-250: "keep tooling choices swappable".
  - from N-208: The template's verb registry.
- N-013 {statement}: Nothing built in 0.1.0 may block the client design: private data never enters the static build, the API reads only the Authorization header, and links are rows that can be turned off.
  - why: These are the choices that close the three High findings, and they are cheapest to keep from the start.
  - from N-223: The three High findings.
  - from N-252: The link-only client model.

### Left out
- N-015 {left-out}: No client area, admin, private bucket or database in 0.1.0, if N-002 keeps its recommended answer.
  - from N-002: The recommended scope.
- N-016 {left-out}: No cross-posting to other blogs. External posts are listed, and the hosted post template waits for the first real post.
  - from N-200: The docs set launches with external posts only.

## Verification
### The release
- N-017 {check later}: When 0.1.0 is tagged, every public address in the docs set's site map shall build and pass the checks in its unit.
  - scenario: Given the tagged commit, when `mise run check` and `mise run test-e2e` run, then both pass and every route in the site map answers 200 from the image.
  - from N-009: The release closes the last step.
- N-018 {check judged}: Each line of a unit shall follow from a line in this unit or a source, or a concern shall name the mismatch.
  - scenario: Given a filled unit, when it is reviewed, then every line links to a source, an input or a node with a reason.
  - from N-213: The plan format's traceability rule.

## Units
- N-020 {unit}: [Foundation](foundation.md)
- N-050 {unit}: [Public site](public-site.md)
- N-090 {unit}: [Release](release.md)
