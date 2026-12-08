# N-071 {unit}: Pages and components
> The mock's components, layout, styles and script ported to an Astro static build, with every public route generated from content and every link relative.

## Overview
**Goal**
- Every public address in the site map builds from content. N-136 N-155
- The pages read and behave as the mock does, so your review starts from the approved look. N-130 N-131 N-134
- The build works under `/markurtz/` today and at the domain later, with no link changes. N-132 N-137
**Scope**
- Components, the layout and head, styles, tokens, fonts, the enhancement script and the routes.
**Out of scope**
- Page art, Studio item pages, embeds and feeds, which are in [Art, sharing and the API](art-sharing-api.md).
**Related**
- The component and rendering statements. N-054 N-055 N-059
- The relative link rule. N-122

## Details
### The port
- N-130 {decision by=planner}: Components are **typed TypeScript render functions ported one to one from the mock's component file, composed by Astro pages and one Astro layout**.
  - [x] **Typed render functions, one per mock component.** Each reads line for line against the mock, so drift is easy to spot. Astro owns routing, the head, assets and bundling.
  - [ ] **Rewrite each as an `.astro` component.** More idiomatic, and every one of about sixty templates is redrawn by hand.
  - [ ] **React components rendered to static HTML.** One component model for 0.2.0, and a framework on pages that need none.
  - why: The look is approved, so the cheapest safe port is the one that can be checked against the mock line by line.
  - from N-234: The mock's components are string templates.
  - from N-073: The drift risk.
- N-131 {decision by=planner}: Behaviour is **the mock's progressive enhancement script, ported to typed TypeScript modules, one per feature, bundled by Astro**.
  - [x] **The mock's script as typed modules.** Theme, list filters, search, video on click, film previews, the viewer, copy and share buttons and the contact form. No framework on public pages.
  - [ ] **React islands for the same features.** The draft 4 plan. About 45 KB more per page, and every behaviour is redrawn.
  - [ ] **Keep `site.js` as a vendored file.** Least work, and no types or tests.
  - why: The behaviour is approved and already works without a framework, which also keeps the JavaScript budget easy.
  - from N-234: One progressive enhancement script.
  - from N-067: The JavaScript budget.
- N-132 {statement}: `pageContext(path)` is ported from the mock: it gives each page `href()`, `img()`, `film()` and `media()`, all relative to that page. Links to a folder end in `/`, since Pages serves its `index.html`.
  - why: One helper makes every internal link relative.
  - from N-122: The relative link rule.
  - from N-234: Every mock link is relative.
- N-133 {statement}: One `Base.astro` layout ports the mock's `layout()`: the head with canonical, preview and theme tags, the skip link, the header, the footer and the contact dialog. Canonical and preview addresses are absolute and come from `SITE_URL`.
  - why: Link previews and canonicals need full addresses, and only those leave the site.
  - from N-098: The domain is one value.

### Styles and type
- N-134 {statement}: `design/tokens.json` holds the tokens, and `mise run tokens` writes `src/styles/tokens.css` from it. The mock's `site.css` and `page-art.css` are split by its section comments into `src/styles/`, imported in the mock's order.
  - why: The tokens were approved as JSON, and the split keeps the mock's order.
  - from N-053: Tokens from JSON.
  - from N-054: Unlayered CSS in the mock's order.
- N-135 {statement}: Inter, Source Serif 4 and Geist Mono come from Fontsource packages, latin subset, bundled by Astro, with no request to Google.
  - why: The privacy rules and budgets forbid Google Fonts.
  - from N-056: Self-hosted fonts.

### Routes
- N-136 {statement}: One route table, `src/lib/pages/routes.ts`, maps every public address to a page function in `src/lib/pages/`, ported from the mock's `build.mjs`. One catch-all Astro page, `src/pages/[...path].astro`, builds them all with `getStaticPaths`, and embeds have their own. The 404 page is `404.astro`, which Pages serves for unknown paths, with a `<base>` so its relative links work at any depth.
  - why: Page functions stay comparable with the mock, and Astro builds the routes.
  - from N-059: Every route is static.
- N-137 {statement}: `astro.config.mjs` reads `SITE_URL` and `WEB_BASE_PATH` from the environment. `web:build` and the e2e suite default to `/markurtz/`, and a build with `WEB_BASE_PATH=/` serves from the root.
  - why: The sub-path lives in one place.
  - from N-118: The Pages sub-path.

## Verification
### Routes and links
- N-138 {check auto run=e2e}: When the site is built with the `/markurtz/` base, every address in the route table shall answer 200 and render its title.
  - scenario: Given the sub-path build served locally, when the e2e suite visits each route, then each answers 200 with its `h1`.
  - from N-136: The routes.
- N-139 {check auto run=unit}: If any page body has an internal link or image address that starts with `/`, then the route tests shall fail and name the page. Astro's own CSS and script addresses carry `base` and are exempt.
  - scenario: Given a page linking to `/about/`, when the route tests run, then they fail on that page.
  - from N-132: Relative links.
- N-140 {check auto run=unit}: Each ported module shall have unit tests for its edge cases: `href()` at each depth, held marks, list filtering by query string and contact form checks.
  - scenario: Given `href("about/")` on a page two levels deep, when the test runs, then it returns `../../about/`.
  - from N-131: Typed modules.

## Examples
### The route table
- N-155 {example}: Every public route and the page function that builds it.
  - from N-136: Routes.
  | Route                                   Page function
  | /                                       home
  | /professional/                          professional
  | /professional/{software,research,speaking}/   softwareList, researchList, speakingList
  | /workshop/                              workshopHub
  | /workshop/{builds,designs,code}/        workshopList
  | /workshop/<sub>/<project>/              workshopProject
  | /studio/ and /studio/<work>/            studioList, studioWork
  | /studio/<work>/<n>/ and /film/          studioItem (in 2.3)
  | /blog/                                  blogList
  | /about/, /uses/, /colophon/, /privacy/  about, uses, colophon, privacy
  | /404, /link-expired/                    notFound, linkExpired
