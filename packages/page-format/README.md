<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# @markurtz/page-format

One page format for albums, client galleries, projects, recipes and posts: what a page document (`page.yaml`, or the page inside a client gallery's `gallery.json`) may hold, how a page is laid out for one view, and the checks a page must pass. The site's build, the browser (the toolbar and the client portal) and the media app's preview all use it, so they lay a page out the same way. It is private to this repository.

```ts
import { pageSchema } from "@markurtz/page-format/schema";
import { compose } from "@markurtz/page-format/compose";
import { pageIssues } from "@markurtz/page-format/checks";
```

## The page document

| Key                                                                     | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| :---------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`, `summary`, `date`, `until`, `priority`, `pin`, `draft`, `tags` | The keys every page with a folder has. `date` and `until` are a year, a month or a day (`2019`, `2017-06`, `2024-12-23`)                                                                                                                                                                                                                                                                                                                                                                                                            |
| the page type's own keys                                                | Checked strictly by the site, one schema per page type (`pageSchema(ownKeys)`)                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `top`                                                                   | `layout` (`behind`, `film`, `side` or `plain`) and `covers`, pictures or films by number; more than one cross-fade as a slideshow, and the first is the card's picture and the link preview                                                                                                                                                                                                                                                                                                                                         |
| `intro`                                                                 | Markdown words under the top                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `flow`                                                                  | `time` (the default): laid out by when each picture was taken. `written`: blocks and sections in the order written, as a post is                                                                                                                                                                                                                                                                                                                                                                                                    |
| `sections`                                                              | Each an `id`, an optional `title` and `text`, and in a page laid out by time a `rule` (`from`, `to`, `places`, `who`, `what`, `scene`, `camera`, `kind`, `items`; every part given must match). A picture goes to the first section that takes it. A written page's sections take no rule: they hold what is written into them                                                                                                                                                                                                      |
| `blocks`                                                                | One flat list. Each an `id`, a `type`, a `width` (1 to 3, 3 by default) and `at`: `before` or `after` a picture, the `start` or `end` of a section, or a `time` (a written page's blocks sit in order, or at a section's start or end). `text` and `note` hold Markdown `text`; `place` holds `places` (`page`, `nearby`, a `section`, or places named by hand with their pins) and a `look` (`line`, `route-line`, `map-card`, `route-map`, `text-card`); `media`, in a written page only, holds `items` and an optional `caption` |

A rule's `from` or `to` may be a day (`2024-12-28`, the whole day) or a time (`2024-12-28T09:30`). Write a time at exactly midnight with no seconds, or in quotes: an unquoted `2024-12-28T00:00:00` reads as the whole day.

In a written page, blocks with no `at` lead the page, so they come before any block placed in a section. In a page laid out by time with no pictures, a section has nothing to place it, so blocks at its start or end don't show; the media app flags the section as matching nothing.

## Laying a page out

`compose(layout, items, view)` takes the document's layout, every picture and film of the page, and the view (the tab, the sort, the filters and the search), and returns the rows: one per day (or per part of a client gallery's day), one per section placed by what it holds, each with its cells (pictures, films and blocks, and their widths), plus the pictures the view leaves and the count. It only arranges: the words each row shows are the caller's. Give it the pictures and films a page shows, drafts left out: a block tied to a draft passes the checks (the record has it) and shows once the draft goes live.

## Development

Plain functions that run in a browser, a Worker and Node alike, with zod for the schemas. Its tests run in `mise run test --block packages`.

## Files

| File             | What it holds                                                                                 |
| :--------------- | :-------------------------------------------------------------------------------------------- |
| `src/schema.ts`  | The page document's schemas: the shared keys, the layout, a client gallery's page             |
| `src/compose.ts` | `compose()`: rows, sections, blocks, widths, sorts, filters and search                        |
| `src/checks.ts`  | The checks beyond the schema: items the media record has, tags the pictures carry, site links |
| `src/dates.ts`   | A page's dates: a year, a month or a day                                                      |
| `tests/`         | Each file's tests                                                                             |
