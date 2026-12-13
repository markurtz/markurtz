<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# @markurtz/media

Mark's tools for photos and films, run from his machine and never deployed: one keeps a Studio album in step with a folder, and one makes client galleries and their links. How to use them is in [DEVELOPING.md](../../DEVELOPING.md#photos-and-films).

## Tasks

```bash
mise run media:studio ~/Pictures/antarctica             # size, upload and record a Studio album
mise run media:gallery --make ~/Pictures/smith-wedding  # make or add to a client gallery
mise run media:gallery --mint smith-wedding --download  # print a client link
mise run media:test                                     # in memory, then as commands on a copy of the repo
```

`media:format`, `media:lint`, `media:scan`, `media:setup` and `media:clean` do what they do everywhere.

## Files

| File | What it holds |
| :--- | :------------ |
| `src/studio.ts` | `media:studio`: checks, repairs, sizes, uploads and records photos and films |
| `src/gallery.ts` | `media:gallery`: client galleries, and their links |
| `src/storage.ts` | Where files go: the R2 buckets, or a local folder |
| `src/nightly-link.ts` | Mints the short-lived link the nightly check of dev opens |
| `tests/` | Unit tests, the Studio tool run as a command, and a by-hand end-to-end run on the dev bucket |

The site and the apps never import from here; what they share with these tools is in [`packages/media-contract`](../../packages/media-contract/README.md).
