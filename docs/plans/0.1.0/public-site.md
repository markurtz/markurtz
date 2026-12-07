# N-050 {unit}: Public site
> Every public page in the docs set, built static from content files, in the approved look of the mock, with the final art.

## Overview
**Goal**
- Every public address in the site map, with its final copy and held markers where a fact is missing. N-051 N-059
- The mock's look and behaviour, ported rather than redrawn. N-054 N-055
- Fast, accessible and readable without JavaScript. N-065 N-066 N-067
**Scope**
- Content and media: the content folders, validation and the public half of the media tool. [2.1 Content and media](#N-070)
- Pages and components: tokens, CSS, components, the list template and every route. [2.2 Pages and components](#N-071)
- Art, sharing and discovery: icons, page art, Studio item pages, embeds, feeds and the contact form. [2.3 Art, sharing and discovery](#N-072)
**Out of scope**
- Client pages, `/s/` shares and `/admin`, which wait for 0.2.0. N-015
**Related**
- The docs set's product, data, design and engineering documents, which hold the detail. N-200

**Figure: From files in git to pages**
![From files in git to pages](figures/public-site.svg)

## Details
### Concerns
- N-073 {concern risk}: The mock is one large script of string templates. Porting it to React components by hand can drift from the approved look in small ways.
  - from N-225: The mock is the closest thing to production code.
  - fix: The visual check (N-068) compares each route against the mock at four widths and both themes, and a diff blocks the merge.

### Content and media
- N-051 {statement}: Content lives in `content/` in folders that mirror the site, typed by Velite schemas behind `src/lib/content/`, with one `labels.yaml`. The build fails on any rule in the content model.
  - why: The docs set locks this model, and one access module keeps the content engine swappable.
  - from N-201: Velite behind `src/lib/content/` is locked.
  - from N-012: One module per service.
- N-052 {statement}: Real content comes from the mock's data and the page finals. Unknown facts carry a held marker, and `content:check-held` fails the production build on any marker left.
  - why: The site must never invent a fact, and launch waits on the held list.
  - from N-204: Launch criterion 1.
- N-063 {decision by=planner}: Public photos and films are prepared by **the media tool in `scripts/media/`, writing to a storage module with a local driver and an R2 driver**.
  - [x] **The media tool, with local and R2 drivers.** sharp, exifr, thumbhash and ffmpeg on the laptop, AVIF and WebP widths, location data stripped. CI uses the local driver.
  - [ ] **A hosted image service.** Less to build, a monthly bill, and photos leave Mark's control.
  - [ ] **Photos committed to git.** No storage account, and the repo grows by gigabytes.
  - why: The docs set locks the tool and the buckets, and the driver split keeps CI free of keys.
  - from N-201: Storage behind `MediaStorage`, with a local driver.

### Pages and components
- N-053 {statement}: `design/tokens.json` is the source of the design tokens, and a `tokens` task writes `tokens.css` from it. A check fails if the two differ.
  - why: The tokens were approved as JSON, and one source cannot drift.
  - from N-201: The token files in the docs set.
- N-054 {statement}: The mock's CSS is ported as plain CSS in cascade layers, split per component. There is no Tailwind or component kit.
  - why: The mock is the approved design, and a utility rewrite risks drift.
  - from N-201: Porting the mock's CSS is the docs set's default.
  - from N-206: The template's web stack also leaves Tailwind out.
- N-055 {statement}: Components are ported from the mock's component file one for one, and every list page uses one `ListPage` template: pinned band, filters, year rail and jump links.
  - why: One template for many genres is a product principle.
  - from N-225: The mock's components.
- N-059 {statement}: Every public route in the site map is static, built with `generateStaticParams` and `dynamic = "error"`. Filters are query strings on the list pages, and search is MiniSearch over a build-time index.
  - why: Public content is in git, so the public site works with every backend off.
  - from N-201: The rendering modes in the docs set.
- N-056 {statement}: Fonts are self-hosted WOFF2, subset, three families within 150 KB.
  - why: The mock loads Google Fonts, which the privacy rules and budgets forbid.
  - from N-204: Launch criterion 3.

### Art, sharing and discovery
- N-057 {statement}: The T4 monogram and the J1 icons come from the final imagery, and the Build Six page art from the rebuild finals, with its runtime loaded as deferred scripts. Reduced motion shows the finished still.
  - why: These are the approved files. Nothing is redrawn.
  - from N-227: Where the finals live.
- N-060 {statement}: Each Studio photo and film gets its own page, a 1200 by 630 preview crop, an embed page framable anywhere, and an oEmbed answer. The three buttons on every photo and film are Copy link, Embed and More.
  - why: Sharing single photos publicly is locked, and it is the public half of the client sharing model.
  - from N-201: The routes and embeds in the docs set.
- N-061 {statement}: The build writes the three blog feeds, the sitemap, `robots.txt`, `llms.txt` and `security.txt`, and generates the profile README's blocks from the same content.
  - why: One content source feeds every surface, so none goes stale.
  - from N-201: Feeds and machine files are static.
- N-064 {statement}: The contact popup posts to one route handler that checks Turnstile and a trap field, then sends through an email module with Resend as its driver. Without JavaScript it is a plain form post.
  - why: It is the one form on the public site, and a module keeps the mail provider swappable.
  - from N-012: One module per service.
  - from N-003: The recommended runtime allows route handlers.

### Rules for every page
- N-065 {statement}: HTML carries all content and links. Scripts add search, filters, the viewer, films, share buttons and motion as small islands.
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
- N-068 {check auto run=visual}: When a route is built, its screenshot shall match the mock at 390, 768, 1280 and 1920 px in both themes.
  - scenario: Given a changed component, when the visual suite runs, then any difference over the threshold fails with an image diff.
  - from N-073: The drift risk.
- N-069 {check auto run=nojs}: With JavaScript off, every page shall show all its content and links.
  - scenario: Given a list page with JavaScript off, when it loads, then every card and link is in the HTML.
  - from N-065: Progressive enhancement.

## Units
- N-070 {unit outline}: Content and media. Velite schemas, content folders from the mock, held markers, the public media tool.
- N-071 {unit outline}: Pages and components. Tokens, ported CSS and components, `ListPage`, every route.
- N-072 {unit outline}: Art, sharing and discovery. Icons and page art, Studio item pages, embeds and oEmbed, feeds, README, contact.
