<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# @markurtz/content

The site's content format: every kind of page and where it lives, the `page.yaml` each page is written in, the settings in `site.yaml`, how a page is laid out for one view, and the checks a page must pass. The site's build, the browser (the toolbar and the client portal) and the Site manager all use it, so they read, write and lay a page out the same way. It is private to this repository. What each file holds, key by key, is in `apps/web/src/content/README.md`, which is written from it.

```ts
import { kindAt, kindSchema, KINDS } from "@markurtz/content/kinds";
import { readPage, writePage } from "@markurtz/content/short";
import { readSite } from "@markurtz/content/site";
import { pageSchema } from "@markurtz/content/schema";
import { compose } from "@markurtz/content/compose";
import { pageIssues, readGalleryPage } from "@markurtz/content/checks";
import { galleryItem, pageForPhotos } from "@markurtz/content/gallery";
```

## Kinds and addresses

`KINDS` lists every kind of page: Home, each page of its own (Professional, the list pages, About, Toolkit and the rest), and each kind of entry (software, a paper, a talk, a project, a recipe, an album, a post). A kind names its folder, how its pages are laid out, its default top, its Cooklang file, whether it has media, whether its entries are pages or cards only, what it calls its entries, and its own keys with their rules. A page of its own may also say that its first section is its heading (`heading`) and which parts it draws itself (`slots`, each under a section written with nothing under it, in order). The site and the Site manager both work from it, so a kind is defined once.

There is one rule for addresses: a page's folder is its address. `professional/software/guidellm/page.yaml` is /professional/software/guidellm, `about/page.yaml` is /about, and the `page.yaml` at the top of the content folder is Home. The only exception is a hosted post, whose folder keeps the month it ran in front of its slug (`blog/posts/2023-03-<slug>`) and is shown at `/blog/<slug>`. `kindAt(folder)` names the kind a folder holds, `addressOf(folder)` the address it's shown at, and `folderOf(address, folders)` the folder an address shows. There are no redirects or second names.

## The short form

A `page.yaml` is written in a short form: the shared keys (`title`, then `summary`, `date`, `until`, `tags`, `draft`, `pin`, `priority`, `order`), then `top` (one word), `covers` (picture numbers), `facts` (the kind's own keys) and `body`, one ordered list of rows that each start with their word: `section`, `text`, `note`, `media`, `place`, `cards`, `gear` or `cook`. Rows need no ids; a block's id comes from its section or its first words, and one written by hand is kept.

`readPage(raw, shape)` reads the short form into the model below (sections and blocks), which `compose()`, the checks and the site work from, and names every problem at its row. `writePage(model, shape, doc)` writes the model back into the file's YAML document, keeping comments, the order written and any row it didn't change. A read then a write of an unchanged page is the file as it was.

## Settings

`site.yaml` holds what pages share. `labels` are the only values a kind's labeled keys may take, by kind and list; a list written as `value: words` gives the words pages show. `filters` are each list page's filter groups, by the kind it lists: a group's heading, how a chosen value reads as a chip, and its values with their words. `weights` are grams in one US cup, for recipes. `readSite(raw)` reads it and `labelsFrom(site)` makes the label checks a kind's schema takes.

`labels` and `filters` are two lists on purpose: a filter group may offer values that aren't labels (with slides, with plans) and words of its own (Mains for `main`). A value's words are written in one of the two, never both, so they can't drift. A filter value that is a label names it by its value, so renaming or merging a label must update the filter values that use it in the same change; the Site manager's Settings does both together.

## The model a page is read into

| Key                                                                     | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| :---------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`, `summary`, `date`, `until`, `priority`, `pin`, `draft`, `tags` | The keys every page with a folder has. `date` and `until` are a year, a month or a day (`2019`, `2017-06`, `2024-12-23`)                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| the page type's own keys                                                | Checked strictly by the site, one schema per page type (`pageSchema(ownKeys)`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `top`                                                                   | `layout` (`behind`, `film`, `side` or `plain`) and `covers`, pictures or films by number; more than one cross-fade as a slideshow, and the first is the card's picture and the link preview                                                                                                                                                                                                                                                                                                                                                                              |
| `intro`                                                                 | Markdown words under the top                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `flow`                                                                  | `time` (the default): laid out by when each picture was taken. `written`: blocks and sections in the order written, as a post is                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `sections`                                                              | Each an `id`, an optional `title` and `text`, a `look` (`grid`, the default; `row`, one row that scrolls; `wide`, each picture the full width; `map`, a route map of its places first), and in a page laid out by time a `rule` (`from`, `to`, `places`, `who`, `what`, `scene`, `camera`, `kind`: every part given must match; `items`, pictures picked by hand on top of what the other parts take). A picture goes to the first section that takes it. A written page's sections hold what is written into them, and take only `items`: picks that follow their words |
| `blocks`                                                                | One flat list. Each an `id`, a `type`, a `width` (1 to 3, 3 by default) and `at`: `before` or `after` a picture, the `start` or `end` of a section, or a `time` (a written page's blocks sit in order, or at a section's start or end). `text` and `note` hold Markdown `text`; `place` holds `places` (`page`, `nearby`, a `section`, or places named by hand, a pin for maps) and a `look` (`line`, `route-line`, `map-card`, `route-map`, `text-card`); `media`, in a written page only, holds `items` and an optional `caption`                                      |
| `rest`                                                                  | `hidden` leaves the pictures and films no section takes (the body's closing Everything else) off the page; left out, they show by day, or at the end of a written page                                                                                                                                                                                                                                                                                                                                                                                                   |

A rule's `from` or `to` may be a day (`2024-12-28`, the whole day) or a time (`2024-12-28T09:30`). Write a time at exactly midnight with no seconds, or in quotes: an unquoted `2024-12-28T00:00:00` reads as the whole day.

In a written page, blocks with no `at` lead the page, so they come before any block placed in a section. In a page laid out by time with no pictures, a section has nothing to place it, so blocks at its start or end don't show; the Site manager flags the section as matching nothing.

## Laying a page out

`compose(layout, items, view)` takes the document's layout, every picture and film of the page, and the view (the tab, the sort, the filters and the search), and returns the rows: one per day (or per part of a client gallery's day), one per section placed by what it holds, each with its cells (pictures, films and blocks, and their widths), plus the pictures the view leaves and the count. It only arranges: the words each row shows are the caller's. Give it the pictures and films a page shows, drafts left out: a block tied to a draft passes the checks (the record has it) and shows once the draft goes live.

## Client galleries

A client gallery keeps its page as the `page` key of its `gallery.json`, its photos named by id. `readGalleryPage(gallery)` reads it with its schema and checks it against the gallery's photos; a gallery's page links nowhere in the public or dev site. The client Worker leaves out a page that fails, so the portal shows the gallery by its parts of the day. `galleryItem(photo)` is a gallery photo as compose() reads it, and `pageForPhotos(page, photos, all)` is the page as a share link sees it (`all` is every photo of the gallery, so it can tell a share of some photos from the whole): nothing tied to a photo the share leaves out. `compose()` takes `only`, the ids a filter of the caller's own leaves, for the portal's deliveries.

## Development

Plain functions that run in a browser, a Worker and Node alike, with zod for the schemas. Its tests run in `mise run test --block packages`.

## Files

| File              | What it holds                                                                                 |
| :---------------- | :-------------------------------------------------------------------------------------------- |
| `src/schema.ts`   | The page document's schemas: the shared keys, the layout, a client gallery's page             |
| `src/compose.ts`  | `compose()`: rows, sections, blocks, widths, sorts, filters and search                        |
| `src/checks.ts`   | The checks beyond the schema: items the media record has, tags the pictures carry, site links |
| `src/gallery.ts`  | A client gallery's photos for compose(), and its page as a share sees it                      |
| `src/dates.ts`    | A page's dates: a year, a month or a day                                                      |
| `src/kinds.ts`    | Every kind of page: its folder, layout, own keys and nouns; a folder's kind and address       |
| `src/short.ts`    | The short form of page.yaml: read into the model, written back keeping the file's comments    |
| `src/rows.ts`     | What each kind's body takes, row by row: the rows that can be added, moved or taken out       |
| `src/pointers.ts` | Every place one page names another, for Rename, Delete and Used by, and the moves they make   |
| `src/site.ts`     | `site.yaml`: labels, filter groups and recipe weights                                         |
| `tests/`          | Each file's tests                                                                             |
