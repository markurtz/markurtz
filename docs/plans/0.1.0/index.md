# N-001 {unit size=large}: markurtz.com 0.1.0
> The first release of the personal site: hello-agentic rendered over the repo and reshaped to its target stack, with every public page built and in place.

The repo is overwritten with a hello-agentic render and then changed freely, with no promise to take later copier updates. The public site is an Astro static build, ported line for line from the approved mock, with small TypeScript modules for behaviour, published as a standalone bundle to GitHub Pages. A small TypeScript API runs serverless on Google Cloud Run for the contact form and oEmbed. 0.1.0 puts all frontend code and every page in place, with held markers where a fact is missing. Mark then corrects the copy and config. Photos are served from a Cloudflare R2 public bucket. The client area follows in 0.2.0. The docs stay as markdown on GitHub, and the site owns the whole Pages address. Nothing is open.

## Overview
**Goal**
- Put all frontend code and every public page in place, mapped to the docs set, for Mark to correct. N-115 N-009
- Start from a hello-agentic render and move it to the target stack: a static Astro site on Pages, and a serverless API. N-104 N-107 N-114
- Keep each tool and service swappable without touching page code. N-012
**Scope**
- The repo: render, cut down, reshape, and its checks, CI and agent layer. [1 Foundation](foundation.md)
- The public site and its API: content, design, art, pages, media, discovery and the server routes. [2 Public site](public-site.md)
- Release: the Pages deploy, the API deploy, version 0.1.0 and the launch gate. [3 Release](release.md)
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
### Settled in round 4
- N-120 {decision by=Mark}: The docs site is **not published: the website takes the whole Pages site, and the docs stay as markdown on GitHub**.
  - [x] **No docs site; the website owns Pages.** (recommended) The docs set is internal planning, the site has its own look, and Zensical's block and its CI jobs are cut. GitHub renders the markdown well enough to read.
  - [ ] **Zensical under `/docs/` on the same Pages site.** Easy: the Pages job builds both and copies Zensical's output into `dist/docs/`. It keeps the Zensical look, with no shared header or nav, and publishes the internal docs.
  - [ ] **Docs inside the Astro build, with Starlight.** One build and a look that can match the site. Replaces Zensical, and is more work than 0.1.0 needs.
  - why: You picked it in round 4. The template puts Zensical at the root of Pages and the app under `/app/`, which is the wrong way round for a personal site.
  - from N-270: Your pick.
  - from N-264: Your question on Zensical.
  - from N-233: The template's Pages layout.

### Settled risks
- N-005 {statement}: hello-agentic does not yet render a TypeScript API, so this repo builds it by hand ahead of the generator, at `apps/api/` where the direction puts it, and keeps the rendered Pages deploy. `docs/template-drift.md` lists every hand-built part for the later migration.
  - why: You confirmed building it by hand, and the list keeps the migration cheap.
  - from N-260: "we need to build by hand ahead of the generator".
  - from N-206: Today's web block is a static Astro build on GitHub Pages, which this plan keeps.
  - from N-262: You confirmed building them by hand.
- N-117 {statement}: GitHub Pages cannot set response headers, so 0.1.0 ships the CSP as a meta tag, without `frame-ancestors` or a report address, and HSTS is GitHub's own. The full header set waits in `config/headers.ts` for a host or proxy that can send it.
  - why: You accepted the meta CSP for the Pages phase.
  - from N-114: The site is a static bundle on Pages.
  - from N-204: Launch criterion 7, an enforced CSP.
  - from N-263: You accepted this.
- N-108 {statement}: The first build commit changes the docs set's stack lines in `engineering/20` and `24` from Next.js on Vercel and Velite to Astro on Pages, YAML content checked by Zod, and the Cloud Run API, and records the change in the decision log.
  - why: The docs set is the spec, so it must say what is built.
  - from N-201: The locked stack.
  - from N-114: The new hosting.

### Foundations
- N-112 {decision by=Mark}: Version 0.1.0 covers **the public site, the contact form and oEmbed; the client area follows in 0.2.0**.
  - [x] **The public site, the contact form and oEmbed; the client area follows in 0.2.0.** The client design stays in the docs and shapes the API now.
  - [ ] **The public site and the client area, with clients switched off in production.** Roughly doubles the work and needs a database and signing keys first.
  - [ ] **The foundation and a skeleton of every page.** Fastest to review, and nothing in it can go live.
  - why: You picked it in round 2.
  - from N-257: Your pick.
- N-114 {decision by=Mark}: The site is hosted as **a static bundle on GitHub Pages, with the API serverless on Google Cloud**.
  - [x] **Pages for the site, Google Cloud serverless for the API.** The rendered web block already deploys to Pages, and the API scales to zero.
  - [ ] **One image on Cloud Run, behind Cloudflare.** The draft 2 recommendation. One deploy, and the API serves every header.
  - [ ] **One image on a small VPS or Fly.io.** No cold starts, and a machine to patch.
  - why: You chose it in round 2, and it keeps the render's own deploy.
  - from N-259: "GitHub Pages for now for the frontend and google cloud serverless approaches".
  - from N-260: "serve the frontend as a standalone dist pushed to github pages".
- N-104 {decision by=Mark}: The repo is **overwritten with a hello-agentic render, then changed freely, with no promise of copier updates**.
  - [x] **Render over the repo, then change it freely.** Start from the generator's real files, cut what the site does not use, add the target stack.
  - [ ] **Copy the paths, verbs and agent layer by hand.** More hand work and more drift from the real render.
  - [ ] **Keep the PR 2 layout, and convert later.** Least work now, and the most to redo.
  - why: You chose it, and it starts from files that already pass the template's checks.
  - from N-256: Your answer in round 1.
- N-116 {decision by=Mark}: Public photos and films are served from **a Cloudflare R2 public bucket**.
  - [x] **A Cloudflare R2 public bucket.** No charge for traffic out, and it is what the docs set locked.
  - [ ] **A Google Cloud Storage bucket behind Cloud CDN.** One cloud for the API and the photos, with traffic out billed.
  - [ ] **Files in the repo, served by Pages.** No storage account, and a 1 GB cap on the site.
  - why: You picked it in round 3.
  - from N-269: Your pick.
- N-115 {statement}: 0.1.0 is done when all frontend code and every page in the site map are in place, with held markers for missing facts and stand-in media. Mark then corrects the copy and config before anything goes live on a domain.
  - why: You want the whole frontend mapped out first, and the held facts are yours to fill.
  - from N-261: "get all of the frontend code in place, all the pages mapped out".
  - from N-204: Launch criteria 1 and 2.
- N-107 {statement}: The site follows hello-agentic's direction for web clients: TypeScript and an Astro static build for the public pages, with behaviour from small TypeScript modules, and an Astro shell with a React and TanStack Router island for the client area in 0.2.0.
  - why: It is the stack the template is converging on, and the public pages need no framework.
  - from N-254: Rendering modes: static Astro, Vite SPA, or Astro with a React and TanStack island.
  - from N-131: Behaviour is the mock's own script, ported.
- N-008 {statement}: When sources disagree, the order in the docs set holds: Mark's latest word, then the docs set, then the mock, then the structure spec, then the page finals.
  - why: Several sources overlap, and the agent building each page needs one rule.
  - from N-202: The docs set's own order of truth.
- N-009 {statement}: The work runs in four steps on `feat/0.1.0-impl`: bring in the docs set from PR 4, then Foundation, then Public site, then Release. Each child unit is planned, built and checked before the next starts.
  - why: The docs set is the spec every later step cites, and the foundation's checks gate everything after it.
  - from N-217: One child at a time.
  - from N-253: Mark made the branch for this work.
- N-010 {decision by=planner}: PR 3 is used as **a parts bin: modules are ported by hand where they still fit**.
  - [x] **A parts bin: port modules by hand where they fit.** The feed, the README generator and the media tool carry over.
  - [ ] **Rebase PR 3 and change it in place.** Keeps history, and keeps Next.js and the passcode model.
  - [ ] **Start clean and ignore PR 3.** Rewrites working code for no gain.
  - why: PR 3 predates most decisions, and its gap table shows which parts are still right.
  - from N-203: The fourteen-row gap.
- N-011 {statement}: PR 2 and PR 3 are superseded by this branch. They stay open for reference and are closed when 0.1.0 merges.
  - why: Closing them is Mark's call.
  - from N-228: PR 2 adapted the older template.
- N-012 {statement}: Every command is a mise verb, and every outside service sits behind one module: content, storage, email, spam check and deploy. Swapping a tool or a provider changes that verb or that module only.
  - why: Tooling and hosting will change, and the verbs are what the later migration keeps.
  - from N-250: "keep tooling choices swappable".
  - from N-208: The template's verb registry.
- N-013 {statement}: Nothing built in 0.1.0 may block the client design: private data never enters the static build, the API reads only the Authorization header, and links are rows that can be turned off.
  - why: These close the three High findings, and are cheapest to keep from the start.
  - from N-223: The three High findings.
  - from N-252: The link-only client model.

### Left out
- N-015 {left-out}: No client area, admin, private bucket or database in 0.1.0.
  - from N-112: The scope you picked.
- N-016 {left-out}: No cross-posting to other blogs. External posts are listed, and the hosted post template waits for the first real post.
  - from N-200: The docs set launches with external posts only.

## Verification
### The release
- N-017 {check later}: When 0.1.0 is tagged, every public address in the docs set's site map shall build and pass the checks in its unit.
  - scenario: Given the tagged commit, when `mise run check` and `mise run test-e2e` run, then both pass and every route in the site map is in the Pages build.
  - from N-115: Every page in place.
- N-018 {check judged}: Each line of a unit shall follow from a line in this unit or a source, or a concern shall name the mismatch.
  - scenario: Given a filled unit, when it is reviewed, then every line links to a source, an input or a node with a reason.
  - from N-213: The plan format's traceability rule.

## Units
- N-020 {unit}: [Foundation](foundation.md)
- N-050 {unit}: [Public site](public-site.md)
- N-090 {unit}: [Release](release.md)
