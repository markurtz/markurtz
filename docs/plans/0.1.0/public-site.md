# N-050 {unit}: Public site
> Every public page in the docs set, built static by Astro from content files for GitHub Pages, in the approved look of the mock, with the final art and a small API beside it.

## Overview
**Goal**
- Every public address in the site map in place, with copy from the sources and held markers where a fact is missing, ready for Mark to correct. N-051 N-059 N-115
- The mock's look and behaviour, ported rather than redrawn. N-054 N-055
- Fast, accessible and readable without JavaScript. N-065 N-066 N-067
**Scope**
- Content and media: content collections, validation and the public half of the media tool. [2.1 Content and media](content-media.md)
- Pages and components: tokens, CSS, the ported components and script, the list template and every route. [2.2 Pages and components](pages-components.md)
- Art, sharing and the API: icons, page art, Studio item pages, embeds, feeds, and the contact and oEmbed routes. [2.3 Art, sharing and the API](art-sharing-api.md)
**Out of scope**
- Client pages, `/s/` shares and `/admin`, which wait for 0.2.0. N-015
**Related**
- The docs set's product, data, design and engineering documents, which hold the detail. N-200

**Figure: From files in git to pages and routes**
![From files in git to pages and routes](figures/public-site.svg)

## Details
### Settled risks
- N-073 {statement}: The port follows the mock line for line (N-130), and the visual check (N-068) reports each route's difference from the mock for your review. Once you approve a page, its screenshot becomes the baseline, and you may still change the look.
  - why: A hand port can drift from the approved look in small ways, and the final review is yours.
  - from N-225: The mock is the closest thing to production code.
  - from N-267: You may change the look, and the final review is yours.

### Content and media
- N-051 {decision by=planner}: Content is typed by **YAML files checked against Zod schemas by one loader in `src/lib/content/`**.
  - [ ] **Astro content collections.** Built in and typed, but they load only inside an Astro build.
  - [ ] **Velite, as the docs set locked.** Works with Astro, and is a second content pipeline beside Astro's own.
  - [x] **YAML read by one loader and checked with Zod.** The content model's rules become Zod schemas, and the same loader serves the site, the scripts and the API.
  - why: The API and the scripts read the same content outside Astro, which collections cannot do, and Velite was chosen for Next.js.
  - from N-201: Velite behind `src/lib/content/` was locked for Next.js.
  - from N-107: The site moves to Astro.
- N-052 {statement}: Content lives in `content/` in folders that mirror the site, with one `labels.yaml`. Real content comes from the mock's data and the page finals. Unknown facts carry a held marker that shows on the page, and `content:check-held` reports every one. It fails only the launch build for the domain, so the Pages build can carry markers while Mark corrects.
  - why: The site must never invent a fact, and launch waits on the held list.
  - from N-204: Launch criterion 1.
  - from N-115: Pages first, then corrections.
- N-063 {decision by=planner}: Public photos and films are prepared by **the media tool in `scripts/media/`, writing through a storage module whose driver is picked by config**.
  - [x] **The media tool, behind a storage module.** sharp, exifr, thumbhash and ffmpeg on the laptop, AVIF and WebP widths, location data stripped. A local driver for development and CI, and an R2 driver for the public bucket.
  - [ ] **A hosted image service.** Less to build, a monthly bill, and photos leave Mark's control.
  - [ ] **Wait for the hosting answer before building it.** Nothing to rework, and every photo page waits.
  - why: The docs set locks the tool, and the driver split keeps CI free of keys.
  - from N-201: Storage behind `MediaStorage`, with a local driver.
  - from N-116: R2 public bucket.
- N-119 {statement}: Until Mark creates the R2 bucket, pages use web-sized stand-in images from the local driver, copied into the Pages build and marked as stand-ins. Media URLs come from one base address in config, so pointing at R2 changes one value.
  - why: You want every page in place now, and stand-in media is already a launch blocker the build tracks.
  - from N-116: R2 public bucket.
  - from N-204: Launch criterion 2, no stand-in media.

### Pages and components
- N-053 {statement}: `design/tokens.json` is the source of the design tokens, and a `tokens` task writes `tokens.css` from it. A check fails if the two differ.
  - why: The tokens were approved as JSON, and one source cannot drift.
  - from N-201: The token files in the docs set.
- N-054 {statement}: The mock's CSS is ported as plain, unlayered CSS, split into one file per section of the mock's stylesheet and loaded in the mock's order. There is no Tailwind or component kit.
  - why: The mock is the approved design, its rules rely on source order rather than layers, and a utility rewrite risks drift.
  - from N-201: Porting the mock's CSS is the docs set's default.
  - from N-206: The template's web stack also leaves Tailwind out.
- N-055 {statement}: Every page renders to plain HTML from the ported components (N-130), and the interactive parts come from the mock's ported script (N-131): filters, search, the viewer, films, share buttons and the contact popup. Every list page uses one `listPage` template.
  - why: Static HTML with small enhancements is the target rendering mode, and one template for many genres is a product principle.
  - from N-107: Astro for the public pages.
  - from N-225: The mock's components.
- N-059 {statement}: Every public route in the site map is a static page built with `getStaticPaths`. Links between pages are relative. N-122 Filters are query strings on the list pages, and search narrows the page's own items by text, as the mock does.
  - why: Public content is in git, so the site works on Pages with the API switched off.
  - from N-118: The Pages sub-path.
  - from N-201: The rendering modes in the docs set.
- N-056 {statement}: Fonts are self-hosted WOFF2, subset, three families within 150 KB.
  - why: The mock loads Google Fonts, which the privacy rules and budgets forbid.
  - from N-204: Launch criterion 3.

### Art, sharing and the API
- N-057 {statement}: The T4 monogram and the J1 icons come from the final imagery, and the Build Six page art from the rebuild finals, with its runtime loaded as deferred scripts. Reduced motion shows the finished still.
  - why: These are the approved files. Nothing is redrawn.
  - from N-227: Where the finals live.
- N-060 {statement}: Each Studio photo and film gets its own page, a 1200 by 630 preview crop, and an embed page that can be framed anywhere. The three buttons on every photo and film are Copy link, Embed and More.
  - why: Sharing single photos publicly is locked, and it is the public half of the client sharing model.
  - from N-201: The routes and embeds in the docs set.
- N-061 {statement}: The build writes the three blog feeds, the sitemap, `robots.txt`, `llms.txt` and `security.txt`, and generates the profile README's blocks from the same content.
  - why: One content source feeds every surface, so none goes stale.
  - from N-201: Feeds and machine files are static.
- N-064 {statement}: The API on Cloud Run has three routes: `POST /contact`, which checks Turnstile and a trap field and sends through an email module with Resend as its driver; `GET /oembed` for Studio items; and a health check. CORS allows only the site's origin, and the site reads the API's address from one config value.
  - why: These are the only public features that need a server.
  - from N-113: TypeScript on Hono, on Cloud Run.
  - from N-114: The site and the API are on different origins.
  - from N-012: One module per service.

### Rules for every page
- N-122 {statement}: Every link from one page to another is a relative path, made by one `href()` helper from the current page's path. Assets and scripts are emitted by Astro under `base`. A check fails the build on any internal link that starts with `/`.
  - why: Relative links keep working when the site moves from the GitHub address to the domain.
  - from N-268: "all links where possible should be relative paths".
  - from N-118: The Pages sub-path.
- N-065 {statement}: HTML carries all content and links. Islands add behaviour and hydrate only when visible or idle. The contact form also works as a plain form post, which the API answers with a redirect back to the site.
  - why: Works without JavaScript is a product principle.
  - from N-200: The product principles.

## Verification
### Quality
- N-066 {check auto run=axe}: While any public route renders, in light or dark, axe shall report no violations.
  - scenario: Given every route at 320 and 1280 px, when the e2e suite runs, then axe reports zero violations.
  - from N-065: Accessible by default.
- N-067 {check auto run=lhci}: If a page goes over its budget for transfer, JavaScript, LCP or CLS, then Lighthouse CI shall fail the build.
  - scenario: Given the home page, when Lighthouse CI runs, then JavaScript stays under 150 KB and LCP under 2.0 s.
  - from N-204: Launch criterion 5.
- N-068 {check auto run=visual}: When a route is built, its screenshot at 390, 768, 1280 and 1920 px in both themes shall be compared with the mock before your approval, and with its approved baseline after.
  - scenario: Given an approved page and a changed component, when the visual suite runs, then a difference over the threshold fails with an image diff.
  - from N-073: The drift risk.
- N-069 {check auto run=nojs}: With JavaScript off, every page shall show all its content and links.
  - scenario: Given a list page with JavaScript off, when it loads, then every card and link is in the HTML.
  - from N-065: Progressive enhancement.

## Units
- N-070 {unit}: [Content and media](content-media.md)
- N-071 {unit}: [Pages and components](pages-components.md)
- N-072 {unit}: [Art, sharing and the API](art-sharing-api.md)
