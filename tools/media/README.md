<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# @markurtz/media

Mark's media tools, run from his machine and never deployed: the `media` command (its `meta` group fixes the facts inside files, and its `catalog` group makes items and changes their records), and the older tool that makes client galleries and their links. How to use the gallery tool is in [DEVELOPING.md](../../DEVELOPING.md#client-galleries).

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

The `catalog` group makes items and changes their records. It never needs the original files and uploads nothing. An item is named by its page path, such as `studio/albums/antarctica` or `lab/projects/coffee-table`, and its record is `apps/web/src/content/media/<page path>.yaml`: its numbered files, their facts, and a history of every run, newest first. Commit the record, and the site shows the change on its next deploy.

```bash
media catalog new album --from ~/Pictures/antarctica                 # an album's file and empty record, facts from the folder
media catalog list album                                             # the items with records
media catalog show studio/albums/antarctica                          # its facts and numbered files
media catalog set studio/albums/antarctica --cover 7                 # title, summary, cover, order, captions, alt text, tags, name, select rule
media catalog set studio/albums/antarctica 3 4 --tags 'subject|penguin'
media catalog draft studio/albums/antarctica 5                       # off the site; live puts it back
media catalog history --since 2026-12-01                             # past runs, newest first
media catalog tags subject                                           # tags with counts, near-identical ones side by side
media catalog tags merge penguins penguin                            # also rename and retire
```

- **Items.** Albums (`studio/albums/`) and Lab projects (`lab/projects/`) can be made new; recipes, talks, papers and hosted posts get a record once their own file is there. A file's number is its address on the media host and never changes; `set --order` changes only the order pages show them in.
- **Renames.** `set --name` gives an item a new short name before its files go up: its file and record move, and the old address redirects.

## Tasks

```bash
mise run //tools/media:gallery --make ~/Pictures/smith-wedding   # make or add to a client gallery
mise run //tools/media:gallery --mint smith-wedding --download   # print a client link
mise run test --block media                                      # in memory, then as commands on a copy of the repo
```

From this folder, `mise run gallery` works too, and a folder you name is read from where you typed it. `format`, `lint`, `scan`, `setup` and `clean` do what they do everywhere.

## Files

| File | What it holds |
| :--- | :------------ |
| `bin/media` | The `media` command: runs `src/cli.ts` with this folder's node and exiftool, from wherever it was typed |
| `src/cli.ts` | Routes `media <group> <command>`, prints help, and sets the exit code |
| `src/meta/` | The meta group: `fix`, `show`, `sheet` and `apply`, and the times, places, pairs, tags and fields they share |
| `src/catalog/` | The catalog group: `new`, `list`, `show`, `set`, `live`, `draft`, `history` and `tags`, and the records, items' own files and tag lists they share |
| `src/sync/select.ts` | The select rule: stars, color labels and keywords |
| `src/shared/` | What every command shares: flags and help, output and progress bars, and one long-running exiftool |
| `src/gallery.ts` | `media:gallery`: client galleries, and their links |
| `src/storage.ts` | Where files go: the R2 buckets, or a local folder |
| `src/nightly-link.ts` | Mints the short-lived link the nightly check of dev opens |
| `tests/` | Unit tests, the tools run as commands (`bin/media` included), and a by-hand end-to-end run on the dev bucket; `tests/fixtures/` holds a GPX track and a Lightroom sidecar, and `tests/helpers/media.ts` makes the other sample files |
| `.mise/` | The tools' own programs (exiftool, ffmpeg) and the `gallery` and `test` tasks |

The site and the apps never import from here; what they share with these tools is in [`packages/media-contract`](../../packages/media-contract/README.md).
