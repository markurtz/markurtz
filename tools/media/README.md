<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# @markurtz/media

Mark's media tools, run from his machine and never deployed: the `media` command (its `meta` group fixes the facts inside files), one tool that keeps a Studio album in step with a folder, and one that makes client galleries and their links. How to use the older two is in [DEVELOPING.md](../../DEVELOPING.md#photos-and-films).

## The media command

`media <group> <command> <what> [flags]`, on your PATH anywhere in the repo through mise. `media` alone, or a group alone, prints its help, and every command takes `--help`, `--dry-run`, `--yes`, `--json`, `--quiet` and `--dev`. Exit codes: 0 OK, 1 failed, 2 usage error, 3 needed an answer it couldn't get.

The `meta` group fixes the facts inside files on this machine. It never takes a destination, never goes online and never uploads.

```bash
media meta fix ~/Pictures/antarctica --track ~/gps/antarctica.gpx    # times, places, tags, words and format, in place
media meta fix ~/Originals/antarctica ~/Exports/antarctica --dry-run  # an original and its exports get the same facts
media meta show ~/Exports/antarctica/IMG_0001.jpg                     # every fact, and the field it came from
media meta sheet ~/Exports/antarctica -o edits.csv --rating 3+        # a sheet to edit in bulk (CSV or YAML)
media meta apply edits.csv                                            # and back into the files
```

- **What fix fills.** Capture time and its zone (`--shift`, `--zone`, or worked out from a GPX track), a place for files with none (`--track`, then neighbors within `--near 30m,2km`, then `--place <town>`), town, state and country from exiftool's own offline list of towns, tags (`--tags subject|penguin;theme|ice`), and title, caption and alt text. `--only times,places,tags,words,format` runs only some of them. When unsure it writes its best guess and lists it with the reason (`--list guesses`).
- **Pairs are one picture.** A RAW and a JPEG of the same name, a Live Photo's still and video, and an original RAW with its exports from another folder of the same run (by name, then by capture time and camera) get the same facts. Where they disagree, the export's facts win. A RAW's Lightroom sidecar (`IMG_0001.xmp`) is read over the RAW and written too; meta never makes one.
- **The sheet.** One row per picture: `file`, `guess`, `taken`, `zone`, `town`, `state`, `country`, `title`, `caption`, `alt`, `subject`, `people`, `theme`, `rating`, `label`, and `also` (its paired files). A blank cell leaves a fact alone, a single `-` clears it, and several tags go in one cell split by `;`.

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
| `bin/media` | The `media` command: runs `src/cli.ts` with this folder's node and exiftool, from wherever it was typed |
| `src/cli.ts` | Routes `media <group> <command>`, prints help, and sets the exit code |
| `src/meta/` | The meta group: `fix`, `show`, `sheet` and `apply`, and the times, places, pairs, tags and fields they share |
| `src/sync/select.ts` | The select rule: stars, color labels and keywords |
| `src/shared/` | What every command shares: flags and help, output and progress bars, and one long-running exiftool |
| `src/studio.ts` | `media:studio`: checks, repairs, places, sizes, uploads and records photos and films, for albums, Lab projects (their Markdown facts), recipes (the picture in their Cooklang facts) and posts |
| `src/gallery.ts` | `media:gallery`: client galleries, and their links |
| `src/storage.ts` | Where files go: the R2 buckets, or a local folder |
| `src/nightly-link.ts` | Mints the short-lived link the nightly check of dev opens |
| `tests/` | Unit tests, the tools run as commands (`bin/media` included), and a by-hand end-to-end run on the dev bucket; `tests/fixtures/` holds a GPX track and a Lightroom sidecar, and `tests/helpers/media.ts` makes the other sample files |
| `.mise/` | The tools' own programs (exiftool, ffmpeg) and the `studio`, `gallery` and `test` tasks |

The site and the apps never import from here; what they share with these tools is in [`packages/media-contract`](../../packages/media-contract/README.md).
