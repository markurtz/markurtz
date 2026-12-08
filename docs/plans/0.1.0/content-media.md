# N-070 {unit}: Content and media
> Every fact the mock shows, moved into typed content files with schemas, with held facts marked and counted, and stand-in media served from one base address.

## Overview
**Goal**
- Every fact on every page comes from a content file, never from page code. N-123 N-125
- Held facts show on the page and are counted, so you can correct them in one pass. N-124
- Photos and films come from one base address, so moving to R2 changes one value. N-126 N-127
**Scope**
- The content files, their schemas, the access module, held markers, the stand-in media and the media tool.
**Out of scope**
- Private photos, collections and client links, which come in 0.2.0. N-015
**Related**
- The content decision. N-051
- The docs set's content model. N-200

## Details
### Content files
- N-123 {statement}: Content lives in `content/` as one YAML file per kind: `site`, `roles`, `education`, `software`, `research`, `talks`, `workshop`, `studio`, `posts`, `uses` and `labels`. Each starts as the mock's own data, record for record. `src/content.config.ts` loads each as an Astro collection with a Zod schema.
  - why: The mock's data is the approved set of facts, and one file per kind is easy for you to edit.
  - from N-234: The mock's data lives in one content module.
  - from N-051: Astro content collections.
- N-125 {statement}: Pages read content only through `src/lib/content/`, which returns typed records and the lookups the pages need: by id, pinned, by role and by year. Nothing else imports the collections.
  - why: Swapping the content source then touches one module.
  - from N-012: One module per service.
- N-128 {statement}: Every record that the IA lets a filter narrow carries its section, sub-section and topics from `labels.yaml`, and a schema rejects a label that is not listed there.
  - why: Labels drive filters, so a typo would hide an item.
  - from N-200: One shared labels file.

### Held facts
- N-124 {statement}: A held fact keeps the mock's two marks: `⟦text⟧` for a guess shown as written, and `[confirm …]` for a missing fact shown as a visible tag. One `held()` renderer draws both. `mise run content:check-held` lists each mark with its file and line, and with `--launch` it fails when any is left.
  - why: Every page can go up now, and nothing guessed can reach the domain unseen.
  - from N-052: Held markers.
  - from N-234: The mock's two marks.

### Media
- N-126 {statement}: Until the R2 bucket exists, photos are the mock's 800-pixel WebP stand-ins and its three stand-in films, in `public/media/`, listed in `content/media.yaml` with their size, credit and a `standin` flag. Each stand-in counts as a held fact.
  - why: You want every page in place now, and stand-in media blocks launch.
  - from N-119: Stand-ins until the bucket exists.
  - from N-204: No stand-in media at launch.
- N-127 {statement}: Every media address goes through one `media()` helper that joins `MEDIA_BASE` with the key. By default the base is the site's own `media/` folder, written as a relative path, and for R2 it is the bucket's public address.
  - why: One value moves every photo to R2.
  - from N-119: One base address in config.
  - from N-122: Relative links inside the site.
- N-129 {statement}: The media tool `scripts/media/` prepares a folder of exports: it strips location data, writes WebP widths at 800, 1600 and 2400 pixels, records sizes in `content/media.yaml`, and uploads through the storage module, whose local and R2 drivers share one interface. The R2 driver is tested against a fake until your bucket exists.
  - why: The docs set locks the tool, and the driver split keeps CI free of keys.
  - from N-063: The media tool behind a storage module.
  - from N-116: R2 public bucket.

## Verification
### Content
- N-151 {check auto run=unit}: If a content record misses a required field or uses an unknown label, then the build shall fail and name the record.
  - scenario: Given a `software.yaml` entry with no `desc`, when `astro check` runs, then it fails naming that entry.
  - from N-123: Schemas.
  - from N-128: Labels.
- N-152 {check auto run=held}: `content:check-held` shall list every held mark, and `--launch` shall fail while any is left.
  - scenario: Given the content as ported, when the check runs, then it lists the marks with file and line, and the launch mode exits non-zero.
  - from N-124: Held marks.
- N-153 {check auto run=unit}: The media tool shall write no location data, and the local and R2 drivers shall pass the same storage tests.
  - scenario: Given a photo with GPS tags, when `prepare` runs, then the WebP files have no GPS data, and the driver tests pass for both drivers.
  - from N-129: The media tool.

## Examples
### Where each page's facts come from
- N-154 {example}: Content files and the pages that read them.
  - from N-123: The content files.
  | File            Read by
  | site.yaml       every page: name, menu, profiles, stats
  | roles.yaml      Professional, its timeline and résumé print
  | software.yaml   Home, Professional, /professional/software/
  | research.yaml   Home, Professional, /professional/research/
  | talks.yaml      Home, Professional, /professional/speaking/
  | workshop.yaml   Home, Workshop, its three lists and project pages
  | studio.yaml     Home, Studio, work, photo, film and embed pages, oEmbed
  | posts.yaml      Home, Blog, section strips, the three feeds
  | media.yaml      every image and film, the colophon's credits
