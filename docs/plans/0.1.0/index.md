# N-001 {unit size=large}: markurtz.com 0.1.0
> The first release of the personal site: the public site from the locked docs set, on a repo laid out like a hello-agentic render so it can move onto the generator later.

This plan takes the locked docs set, the 51-page mock and the final imagery to a first release. 0.1.0 is every public page, built static from files in git, with the contact form and oEmbed as its only server routes. The client area is designed in but ships in 0.2.0. The repo copies the paths, verbs and agent layer of a hello-agentic web render by hand, so adopting the generator later is a file move, not a rewrite. Every tool runs behind a mise verb and every service behind one module, so either can be swapped. Three questions are open: scope, runtime and how to adopt the template.

## Overview
**Goal**
- Ship every public page in the docs set, accurate, fast and accessible, from content files Mark edits. N-008 N-009
- Lay the repo out like a hello-agentic web render, so migrating is moving files. N-004 N-012
- Keep each tool and service swappable without touching page code. N-012
**Scope**
- The repo foundation: layout, verbs, checks, CI and the agent layer. [1 Foundation](foundation.md)
- The public site: content, design, art, pages, media and discovery. [2 Public site](public-site.md)
- Release: environments, deploy, version 0.1.0 and the launch gate. [3 Release](release.md)
**Out of scope**
- The client area, admin and private media, which come in 0.2.0. N-015
- Cross-posting to Dev.to and Hashnode. N-016
**Related**
- The docs set in `docs/site/`, which this plan builds and does not restate. N-200
- The earlier plan in `docs/plans/website-implementation-plan.md`, kept as history. N-010

**Figure: What 0.1.0 builds, and what waits for 0.2.0**
![What 0.1.0 builds, and what waits for 0.2.0](figures/system.svg)

## Details
### Open questions
- N-002 {question by=Mark open}: Version 0.1.0 covers **the public site and the contact form; the client area follows in 0.2.0**.
  - [ ] **The public site and the contact form; the client area follows in 0.2.0.** (recommended) Smallest release that can go live once the held facts are in. The client design stays in the docs and shapes the runtime now.
  - [ ] **The public site and the client area, with clients switched off in production.** One release proves the whole stack. It roughly doubles the work and needs Supabase, R2 and signing keys before 0.1.0.
  - [ ] **The foundation and a skeleton of every page.** Fastest to review, and nothing in it can go live.
  - why: It sets how much is built before Mark sees a working site, and which accounts he must create first.
  - from N-251: The client galleries were part of the first ask, so deferring them is a real cost.
  - from N-204: Launch already waits on every held fact, so the clients do not gate going live.
  - from N-223: Clients stay off in production until the three High findings are verified anyway.
- N-003 {question by=Mark open}: The site runs as **one Next.js app on Vercel, static pages plus route handlers**.
  - [ ] **One Next.js app on Vercel, static pages plus route handlers.** (recommended) What the docs set locks. One language, and the client API lands in the same app in 0.2.0. It departs from the template's web block, which is static only.
  - [ ] **A static export, plus a Python API and database in containers.** The template's web, api and db blocks as they are. Adds a second language and a container host, and reopens the locked Drizzle and Supabase choices.
  - [ ] **A static export on GitHub Pages for 0.1.0, a server later.** Matches the template exactly for now. The contact form needs a form service, and 0.2.0 moves hosts.
  - why: It is the one choice here that is costly to reverse, and the docs set and the template disagree on it.
  - from N-201: The docs set locks Next.js 16 on Vercel with route handlers.
  - from N-206: The template's web block is a static export or an Astro build.
  - from N-211: The template rejected a server-rendered app and Vercel for its own reasons, which were about docs and desktop shells.
- N-004 {question by=Mark open}: The repo adopts hello-agentic by **copying a web render's paths, verbs and agent layer by hand now, and running copier once the generator supports this site**.
  - [ ] **Copy the paths, verbs and agent layer by hand, and run copier later.** (recommended) No dependency on a generator still changing. The mapping in N-037 makes the later switch a check, not a redesign.
  - [ ] **Render hello-agentic now with the web block, and override what differs.** As ACLC did. Every template change churns this repo, and the web block's static export must be overridden.
  - [ ] **Keep the PR 2 layout from template-apache2.0, and convert later.** Least work now, and the most to redo at migration.
  - why: You asked for a structure that is easy to migrate while the template is still in progress.
  - from N-250: "keep structure easy to migrate".
  - from N-221: Until the generator gains an agent-layer answer, copier update overwrites ported agent paths.

### Concerns
- N-005 {concern risk}: Picking the recommended runtime puts this repo off the template's web block in two files: the Next.js config and the deploy task.
  - from N-003: The recommended option.
  - from N-206: The web block assumes a static export.
  - fix: Record both as deviations in `.config/agents.toml` notes and in the N-037 mapping, and raise a hello-agentic issue for a server option.
- N-006 {concern missing}: Going live waits on about 45 held facts and Mark's own photos, so 0.1.0 can reach a preview but not the domain until they are in.
  - from N-204: Launch criteria 1 and 2.
  - fix: Build with held markers, and keep `content:check-held` in the production build so nothing guessed ships.

### Foundations
- N-008 {statement}: When sources disagree, the order in the docs set holds: Mark's latest word, then the docs set, then the mock, then the structure spec, then the page finals.
  - why: Several sources overlap, and the agent building each page needs one rule.
  - from N-202: The docs set's own order of truth.
- N-009 {statement}: The work runs in four steps on `feat/0.1.0-impl`: bring in the docs set from PR 4, then Foundation, then Public site, then Release. Each child unit is planned, built and checked before the next starts.
  - why: The docs set is the spec every later step cites, and the foundation's checks gate everything after it.
  - from N-217: One child at a time: plan it, deliver it, then the next.
  - from N-253: Mark made the branch for this work.
- N-010 {decision by=planner}: PR 3 is used as **a parts bin: modules are ported by hand where they still fit**.
  - [x] **A parts bin: port modules by hand where they fit.** The content config, feed and README generator carry over. Access, schema and routes do not.
  - [ ] **Rebase PR 3 and change it in place.** Keeps history, and keeps the passcode model the docs retired.
  - [ ] **Start clean and ignore PR 3.** Rewrites working code for no gain.
  - why: PR 3 predates most decisions, and its gap table shows which parts are still right.
  - from N-203: The fourteen-row gap between PR 3 and the docs set.
  - from N-223: The access code carries the three High findings.
- N-011 {statement}: PR 2 and PR 3 are superseded by this branch. They stay open for reference and are closed when 0.1.0 merges.
  - why: Closing them is Mark's call, and they hold review history.
  - from N-228: PR 2 adapted the older template-apache2.0.
- N-012 {statement}: Every command is a mise verb, and every outside service sits behind one module: content, database, storage, email, spam check and hosting. Swapping a tool or a provider changes that verb or that module only.
  - why: Tooling may change, and the template's verbs are what migration keeps.
  - from N-250: "keep tooling choices swappable".
  - from N-208: The template's verb registry.
- N-013 {statement}: Nothing built in 0.1.0 may block the client design: private data never enters the static output, the API reads only the Authorization header, and links are rows that can be turned off.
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
  - scenario: Given the tagged commit, when `mise run check` and `mise run test-e2e` run, then both pass and every route in the site map answers 200.
  - from N-009: The release closes the last step.
- N-018 {check judged}: Each line of a unit shall follow from a line in this unit or a source, or a concern shall name the mismatch.
  - scenario: Given a filled unit, when it is reviewed, then every line links to a source, an input or a node with a reason.
  - from N-213: The plan format's traceability rule.

## Units
- N-020 {unit}: [Foundation](foundation.md)
- N-050 {unit}: [Public site](public-site.md)
- N-090 {unit}: [Release](release.md)
