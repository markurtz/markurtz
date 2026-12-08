# N-072 {unit}: Art, sharing and the API
> The final art on every page, a page for each Studio photo and film with its embed, the feeds and machine files, and the small API for contact and oEmbed.

## Overview
**Goal**
- The approved art, icons and motion, used as delivered. N-141 N-142
- Every Studio photo and film can be linked, previewed and embedded on its own. N-143 N-144
- Feeds, machine files and the profile README come from the same content. N-145 N-146
- A small API on Cloud Run for the contact form and oEmbed. N-147 N-148 N-149 N-150
**Scope**
- Art files and runtime, Studio item and embed pages, preview images, feeds, machine files, the README generator and the API.
**Out of scope**
- Client shares under `/s/`, which come in 0.2.0. N-015
**Related**
- The API decision. N-113
- The API routes. N-064

## Details
### Art
- N-141 {statement}: The monogram, icons, heroes, covers, banners and edge art are copied from the mock's `media/art/` into `public/media/art/` as delivered, and the icon set is ported from the mock's `icons.mjs`.
  - why: These are the approved files. Nothing is redrawn.
  - from N-057: The final imagery.
- N-142 {statement}: The Build Six runtime, `page-art.js`, `art-motion.js`, `field2.js` and one subject file per page, is copied into `public/assets/art/` and loaded deferred only on pages with art. Without JavaScript, or with reduced motion, the still SVG shows.
  - why: The runtime is the approved final, and the still keeps pages readable without it.
  - from N-057: Deferred art scripts.
  - from N-065: Works without JavaScript.

### Sharing
- N-143 {statement}: Each Studio photo has a page at `/studio/<work>/<n>/` and each film at `/studio/<work>/film/`, with Copy link, Embed and More. The build crops each one's preview image to 1200 by 630 with sharp, into `media/og/`.
  - why: Sharing single photos publicly is locked, and previews need a fixed crop.
  - from N-060: Studio item pages.
- N-144 {statement}: Each Studio item also has an embed page at `/embed/studio/<work>/<n|film>/`, marked `noindex` and framable anywhere, which links back to its own page.
  - why: Embeds are the public half of the sharing model.
  - from N-060: Embed pages.
  - from N-117: The meta CSP has no `frame-ancestors`.

### Feeds and machine files
- N-145 {statement}: Astro endpoints write `/blog/feed.xml`, `/blog/atom.xml`, `/blog/feed.json`, `/sitemap.xml`, `/robots.txt`, `/llms.txt` and `/.well-known/security.txt` from content, with absolute addresses from `SITE_URL`.
  - why: Feed readers and crawlers need full addresses.
  - from N-061: Feeds and machine files.
- N-146 {statement}: `mise run gen` rewrites the blocks between markers in the profile `README.md` from content: pinned software, latest posts and talks.
  - why: The repo is the GitHub profile, and one source keeps it current.
  - from N-061: The README blocks.

### The API
- N-147 {statement}: `apps/api/` is a Hono app with one module per concern: `config` reads and checks the environment with Zod, `email` has Resend and console drivers, `spam` has Turnstile and test drivers, and `routes` holds contact, oEmbed and health.
  - why: Each outside service sits behind one module.
  - from N-012: One module per service.
  - from N-113: Hono on Cloud Run.
- N-148 {statement}: `POST /contact` accepts JSON or a plain form post with name, email, message, the trap field and the Turnstile token. A filled trap returns success and sends nothing. A form post is answered with a redirect back to the site.
  - why: The form must work without JavaScript and quietly drop bots.
  - from N-064: The contact route.
  - from N-065: The plain form post.
- N-149 {statement}: `GET /oembed?url=` answers for any Studio photo or film address with a rich `iframe` of its embed page. The API reads the Studio records from `content/studio.yaml`, which the image copies in.
  - why: The API and the site share one content source.
  - from N-064: The oEmbed route.
  - from N-123: The content files.
- N-150 {statement}: Every API response carries HSTS, `nosniff`, a referrer policy and a strict CSP, and CORS allows only `SITE_ORIGIN`.
  - why: The API can send the headers that Pages cannot.
  - from N-095: The API's header set.

## Verification
### Sharing and the API
- N-156 {check auto run=unit}: The API's tests shall cover each route's success and refusal: bad input, a filled trap, a failed spam check, an unknown oEmbed address, the redirect for form posts and the headers.
  - scenario: Given a contact post with a bad email, when the test runs, then the API answers 400 and sends no mail.
  - from N-148: The contact route.
  - from N-149: The oEmbed route.
- N-157 {check auto run=e2e}: Every embed page shall be `noindex`, every feed shall parse, and every Studio item page shall carry its own preview image.
  - scenario: Given the build, when the e2e suite runs, then the feeds parse and each item page's `og:image` points at its crop.
  - from N-143: Item pages.
  - from N-145: Feeds.
