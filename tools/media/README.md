<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# @markurtz/media

Mark's tools for photos and films, run from his machine and never deployed: one keeps a Studio album in step with a folder, and one makes client galleries and their links. How to use them is in [DEVELOPING.md](../../DEVELOPING.md#photos-and-films).

## Tasks

```bash
mise run //tools/media:studio ~/Pictures/antarctica              # size, upload and record a Studio album
mise run //tools/media:studio ~/Pictures/desk --project desk     # or a Lab project's, a recipe's or a post's photos
mise run //tools/media:gallery --make ~/Pictures/smith-wedding   # make or add to a client gallery
mise run //tools/media:gallery --mint smith-wedding --download   # print a client link
mise run test --block media                                      # in memory, then as commands on a copy of the repo
```

From this folder, `mise run studio` and `mise run gallery` work too, and a folder you name is read from where you typed it. `format`, `lint`, `scan`, `setup` and `clean` do what they do everywhere.

## Files

| File | What it holds |
| :--- | :------------ |
| `src/studio.ts` | `media:studio`: checks, repairs, places, sizes, uploads and records photos and films, for albums, Lab projects (their Markdown facts), recipes (the picture in their Cooklang facts) and posts |
| `src/gallery.ts` | `media:gallery`: client galleries, and their links |
| `src/storage.ts` | Where files go: the R2 buckets, or a local folder |
| `src/nightly-link.ts` | Mints the short-lived link the nightly check of dev opens |
| `tests/` | Unit tests, the Studio tool run as a command, and a by-hand end-to-end run on the dev bucket |
| `.mise/` | The tools' own programs (exiftool, ffmpeg) and the `studio`, `gallery` and `test` tasks |

The site and the apps never import from here; what they share with these tools is in [`packages/media-contract`](../../packages/media-contract/README.md).
