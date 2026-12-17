<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# @markurtz/media

Mark's media tools, run from his machine and never deployed: the `media` command (its `meta` group fixes the facts inside files, its `catalog` group makes items and changes their records, and its `sync` group sends pictures, films and files to the media host and client galleries to the private bucket). How to deliver a client gallery is in [DEVELOPING.md](../../DEVELOPING.md#client-galleries).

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

- **What fix fills.** Capture time and its zone (`--shift`, `--zone`, or worked out from a GPX track), a place for files with none (`--track`, then neighbors within `--near 30m,2km`, then `--place <town>`), town, state and country from exiftool's own offline list of towns, tags (`--tags what|animals|penguin;scene|ice`), and title, headline, caption, alt text, creator, credit, copyright and model release (`--release unlimited`). `--only times,places,tags,words,format` runs only some of them. When unsure it writes its best guess and lists it with the reason (`--list guesses`).
- **Pairs are one picture.** A RAW and a JPEG of the same name, a Live Photo's still and video, and an original RAW with its exports from another folder of the same run (by name, then by capture time and camera) get the same facts. Where they disagree, the export's facts win. A RAW's Lightroom sidecar (`IMG_0001.xmp`) is read over the RAW and written too; meta never makes one.
- **The sheet.** One row per picture: `file`, `guess`, `taken`, `zone`, `town`, `state`, `country`, `title`, `headline`, `caption`, `alt`, `creator`, `credit`, `copyright`, `release`, `who`, `what`, `scene`, `rating`, `label`, and `also` (its paired files). A blank cell leaves a fact alone, a single `-` clears it, and several tags go in one cell split by `;`.

The `catalog` group makes items and changes their records. It never needs the original files and uploads nothing. An item is named by its page path, such as `studio/albums/antarctica` or `lab/projects/coffee-table`, and its record is `apps/web/src/content/media/<page path>.yaml`: its numbered files, their facts, and a history of every run, newest first. Commit the record, and the site shows the change on its next deploy.

```bash
media catalog new album --from ~/Pictures/antarctica                 # an album's file and empty record, facts from the folder
media catalog list album                                             # the items with records
media catalog show studio/albums/antarctica                          # its facts and numbered files
media catalog set studio/albums/antarctica --cover 7                 # title, summary, cover, order, captions, alt text, tags, name, select rule
media catalog set studio/albums/antarctica 3 4 --tags 'what|animals|penguin'
media catalog draft studio/albums/antarctica 5                       # off the site; live puts it back
media catalog history --since 2026-12-01                             # past runs, newest first
media catalog tags what                                              # tags with counts, near-identical ones side by side
media catalog tags merge penguins penguin                            # also rename and retire
```

- **Items.** Albums (`studio/albums/`) and Lab projects (`lab/projects/`) can be made new; recipes, talks, papers and hosted posts get a record once their own file is there. A file's number is its address on the media host and never changes; `set --order` changes only the order pages show them in.
- **Renames.** `set --name` gives an item a new short name before its files go up: its file and record move, and the old address redirects.

The `sync` group is the only one that sends files. `media sync <folder>` matches the folder's files with an item's record by a fingerprint (of a picture's or film's pixels, or of a whole PDF or download), so this machine keeps no state of its own and a change of metadata never sends a picture or film again. It sends only the pictures that pass the select rule, and every film, PDF and download the item takes; shows what changes, asks, then uploads four at a time and writes the record after each file, so a run that stops picks up where it left off.

```bash
media sync ~/Exports/antarctica --dry-run                            # what would change, and nothing more
media sync ~/Exports/antarctica --to studio/albums/antarctica        # to the item named
media sync ~/Exports --rating 4+ --not-keyword private               # each folder to its own item, by this run's rule
media sync ~/Talks/compression --to talk what-survives-compression  # a talk's slides
media sync remove studio/albums/antarctica 03 IMG_0412.jpg           # take named files out; nothing else is ever removed
```

- **Which item.** `--to` names it. Otherwise each folder goes to the item whose record shares its pictures, then to the album named after the folder, and a folder that matches nothing becomes a new album the way `media catalog new album --from` makes one (it asks first).
- **Which pictures.** The select rule, in Lightroom's terms: star rating, color label and keywords. The default is in [`select.yaml`](select.yaml) (3 stars or more, never keyworded `private`); `media catalog set <item> --select "4+ stars"` sets an item's own, and `--rating 4+`, `--label`, `--keyword`, `--not-keyword` and `--all` set one run's. A RAW's rating comes from its Lightroom sidecar, so export with Metadata set to All Metadata. A RAW never goes up: one with no export is listed with "export it from Lightroom". HEIC is turned into a JPEG with macOS's `sips` first.
- **What each picture gets.** WebP copies at 480, 960, 1600 and 2400 pixels wide (never wider than the picture), quality 82, and a blurred preview in the record. The copies hold only the camera, lens and exposure, the time and its zone, the town, state and country, and the title, caption and alt text: no GPS, serial numbers, owner's name, editing history, face regions or street lines. The record keeps the place at town level, with the town's center for the map.
- **What each film gets.** An H.264 MP4 at 1080p, and a 4K one for a film that big (never larger than the film), both starting to play before they finish loading, plus a poster from its first second and a blurred preview. The copies keep no metadata at all; the record keeps the time, town, camera, words and tags. An HDR film stays, with a note to export an SDR copy. Films need ffmpeg and ffprobe, which mise installs with the media tools.
- **What each PDF and download gets.** A PDF goes up as it is, with its page count, its size and a cover: its first page drawn by Quick Look on a Mac (`pdftoppm` elsewhere, or the one `MEDIA_PDFTOPPM` names) and copied like a picture. Any other file (3D, CAD, data) goes up as it is, with its size and media type. Each sits under its version, keeping its own name made safe: `lab/projects/bench/03/3fa9c2e1/bench-plans.pdf`. A talk's slides start out all rights reserved; papers and Lab downloads start with no license, as they carry their own.
- **Which kinds go where.** Albums, client galleries and recipes take pictures and films; projects, experiments and posts take everything; talks take pictures, films and PDFs; papers take only PDFs. A file the item doesn't take is listed and stays.
- **Cameras and lenses.** A record names each picture's and film's camera and lens as Toolkit does (`toolkit.yaml`, by `@markurtz/media-contract/gear`'s key, and each item's `exif` names), so its page links them there. sync adds a camera or lens Toolkit doesn't list: a Canon body to Canon bodies, an action camera to Action and 360, a Canon lens to Wide, Standard, Telephoto or APS-C by its range; anything else is listed with the line to add. An album's `camera` and `lenses` facts are filled in from its files, the most used first.
- **Outcomes.** Each file is new, re-edited (new pixels), renamed, details changed (the record changes and nothing is sent), repaired (a copy the host lacks is sent again), same, or missing (gone from the folder, and left alone). A picture on the site that no longer passes the rule is listed with the command that takes it off.
- **Gaps.** A picture or film with no time, zone, place or alt text stops the run, with the `media meta` command that fills it. `--allow-gaps` sends it anyway; one with no alt text stays a draft.
- **Where it uploads.** With `MEDIA_DRIVER=r2` and the `R2_*` keys in your `.env`, to the media bucket; otherwise to `apps/web/public/media/`, to try a run. It refuses to upload from CI.
- **Client galleries.** `media sync <folder> --to gallery <name>` sends every photo (unless the run passes a rule) to the private bucket: a grid size, a viewer size, the 600×315 share crop and the original, a zip for "Download all", and `gallery.json`, which keeps each photo's fingerprint. Nothing about a client enters the repo. New photos join a new dated delivery; a photo gone from the folder stays until `media sync remove` names it, which deletes its files at once, and a removed photo's id never goes to a later one. A photo's identity is its name and pixels: same pixels under a new name is renamed, new pixels under its name is re-edited (and a film loses copies its new version lacks), and a photo sent before fingerprints were kept is sent once more. A film named like a still (a Live Photo's video) and a file over 4.9 GB, too big for one upload, are listed and stay. Galleries take pictures and films (1080p and 4K copies, sized from the poster, played in the portal's viewer through byte-range requests). `--dev` works on the dev bucket; without `MEDIA_DRIVER=r2` galleries go to `tools/media/.clients/` (or `MEDIA_CLIENT_DIR`), with KV in a file there.

## Client links and upkeep

- `media catalog link <gallery> [--download] [--expires days] [--note]` makes a signed client link; `links [gallery]` lists them, live or not, with the shares each made; `revoke <id>` stops one, and its shares, for good.
- `media catalog remove <item>` shows what goes and asks. A public item loses its record and its own file, and its copies wait for `clean`; a gallery's links are revoked and its files deleted at once.
- `media catalog hosts [item] [--delete-stray]` lists files a record names but the host lacks, with the sync command that restores them, and stray files no record or recent release uses (deleted only with the flag).
- `media catalog clean` deletes old copies 30 days after the newest release stopped using them, reading each release tag's records with git. A copy also stays while the deployed release (the highest version, as the deploy picks it) or any of origin's branches uses it, so an open pull request's preview keeps its photos. It deletes nothing while git can't tell what is in use: no repository, no origin/main with records, branches or release tags that differ from origin's (`git fetch origin --prune --tags --force`; checking needs origin in reach), or a release it must keep that predates the records. `hosts --delete-stray` refuses for the same reasons.
- `media catalog fill` adds what a record lacks and can get without the originals: previews from the host's smallest copy, map pins from towns, licenses by kind.

## Tasks

```bash
mise run test --block media                       # in memory, then as commands on a copy of the repo
MEDIA_E2E=1 mise run test --block media --e2e     # by hand: a sample gallery on the dev bucket and dev.markurtz.com
```

`format`, `lint`, `scan`, `setup` and `clean` do what they do everywhere. The `media` command is the only other way in: there are no other tasks.

## Files

| File                  | What it holds                                                                                                                                                                                                                                 |
| :-------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bin/media`           | The `media` command: runs `src/cli.ts` with this folder's node and exiftool, from wherever it was typed                                                                                                                                       |
| `src/cli.ts`          | Routes `media <group> <command>`, prints help, and sets the exit code                                                                                                                                                                         |
| `src/meta/`           | The meta group: `fix`, `show`, `sheet` and `apply`, and the times, places, pairs, tags and fields they share                                                                                                                                  |
| `src/catalog/`        | The catalog group: `new`, `list`, `show`, `set`, `live`, `draft`, `history`, `tags`, `link`, `links`, `revoke`, `remove`, `hosts`, `clean` and `fill`, and the records, items' own files, tag lists and Toolkit's gear (`gear.ts`) they share |
| `src/sync/`           | The sync group: `send` (what `media sync <folder>` runs) and `remove`, the select rule, matching by fingerprint, the records' files, `make/` (each kind's web copies) and `gallery.ts` (client galleries)                                     |
| `select.yaml`         | The default select rule                                                                                                                                                                                                                       |
| `src/shared/`         | What every command shares: flags and help, output and progress bars, jobs a few at a time, one long-running exiftool, and where client galleries live (`client.ts`)                                                                           |
| `src/storage.ts`      | Where files go: the R2 buckets, or a local folder                                                                                                                                                                                             |
| `src/nightly-link.ts` | Mints the short-lived link the nightly check of dev opens                                                                                                                                                                                     |
| `tests/`              | Unit tests, the tools run as commands (`bin/media` included), and a by-hand end-to-end run on the dev bucket; `tests/fixtures/` holds a GPX track and a Lightroom sidecar, and `tests/helpers/media.ts` makes the other sample files          |
| `.mise/`              | The tools' own programs (exiftool, ffmpeg) and the `test` task                                                                                                                                                                                |

The site and the apps never import from here; what they share with these tools is in [`packages/media-contract`](../../packages/media-contract/README.md).
