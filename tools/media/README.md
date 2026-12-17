<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# @markurtz/media

Mark's media tools, run on his machine and never deployed: the media app, a local web page for his folders of photos, and the jobs that fix the facts inside files (`src/meta/`), make items and change their records (`src/catalog/`), and send pictures, films and files to the media host and client galleries to the private bucket (`src/sync/`). How to deliver a client gallery is in [DEVELOPING.md](../../DEVELOPING.md#client-galleries).

## The app

`media` (on PATH anywhere in the repo, through mise) starts the app on `127.0.0.1:5180` and opens it in the browser; `--port` picks another port, `--no-open` only prints the address, and `--dev` starts with jobs on the dev bucket and client Worker (the Dev switch in the top bar does the same, and turns it amber).

- **Library.** The folders it shows and the Google Maps Timeline exports it reads are `MEDIA_LIBRARY` and `MEDIA_TIMELINE` in the repo's `.env`, each paths joined by colons. The app changes only those two lines. `MEDIA_ENV` names another file to read them from instead; only the end-to-end test sets it.
- **Safety.** It answers only on 127.0.0.1, to a Host of 127.0.0.1 or localhost, so no other machine or web page reaches it. The address it prints carries a key made for that launch, which the page trades for a SameSite cookie; it sends no CORS headers. It reads and serves files inside the library's folders only, and upload keys stay in `.env`, out of the page.
- **Cache.** Each folder it reads gets a `.media-cache/`: what exiftool and ffprobe said of each file, by its size and time, in SQLite, and its thumbnails (a picture's pixels, a RAW's or HEIC's embedded preview, a film's first frame, a PDF's first page). Every job skips it as a hidden folder. Each library folder's cache also keeps the history of the app's writes (`log.jsonl`), which Undo reads: deleting a cache loses time, and that folder's undo history.
- **Stacks and statuses.** A folder shows every file beneath it, a RAW stacked with its exports and a Live Photo's still with its video, grouped by day. Each stack stands with each place it goes (the items its `.media.yaml` names, else the item with its pictures): Out of sync (changed, deselected, missing), Local (not selected, blocked with each reason, ready) or Online (public, client, draft), the most urgent shown on the grid. They come from the records and each gallery's `gallery.json`, matched as a sync matches them; the host itself isn't checked.
- **Editing.** Tags, place, time and words for the files picked, a fix, a sheet, Lightroom's face names and an undo all open the same review first: what changes in which file, with linked guesses (a place's coordinates and names, a time and its zone) accepted together. Nothing is written until it's accepted, and a file changed since the review is refused. The history lists every write by day, and Undo reviews putting each file back; a field changed since stays as it is.
- **Inspector.** A stack's camera and lenses link to the site's Toolkit (or say Toolkit doesn't list them yet), and names Lightroom gave faces that aren't among its Who tags can be added as Who, by the path the library already tags that name with.
- **Faces.** The Faces panel lists every name Lightroom's face regions give across the library, with how many pictures still lack it. For one, it tags every such picture, as the face's Who path, its name, or any tag in any group, and the review shows each picture to keep or leave out.
- **Duplicates and sheets.** Files with the same pixels as another in the library, by the fingerprint a sync uses, are listed in the sidebar. The Sheets panel downloads the folder's sheet as CSV or YAML, and applying an edited one opens its review.
- **Watching.** A change in the library's folders rereads the folder shown.
- **Keys.** Arrows move (Shift selects as it goes), Space previews, T, P, K and A open tags, place, time and words, ⌘A selects the day, / searches, and ? lists them.

The server is Hono (`src/app/`), the page React with TanStack Query and Virtual (`src/page/`), served by Vite with no build step.

## Jobs

Every job is a function that takes what it is asked and a `Job` (`src/shared/job.ts`): `dryRun` works out what it would do and changes nothing, so it is the preview, and the same call without it makes the change; `dev` uses the dev bucket and client Worker; `by` names what ran it in a record's history; `progress` hears each step of a long job, and `signal` stops one between steps. A request that can't be done as asked throws an `InputError` that says why; anything else that fails is a fault.

### Fixing files

`fixFiles`, `showFiles`, `makeSheet`, `planSheet` and `writeEdits` work on files on this machine. They never take a destination, never go online and never upload.

- **What a fix fills.** Capture time and its zone (a shift, a zone, a pair of photos that gives a camera's clock drift, or worked out from a track), a place for files with none (from a GPX track or a Google Maps Timeline export, then the same camera's neighbors by file number, then neighbors by time, then a town given), town, state and country from exiftool's own offline list of towns, tags (`what|animals|penguin;scene|ice`), and title, headline, caption, alt text, creator, credit, copyright and model release. `only` runs only some of times, places, tags, words and format. When unsure it writes its best guess and lists it with the reason.
- **Rounds.** A place found can give a zone, and a zone a time, which can lend a place to a neighbor: the fix runs in rounds until nothing changes, five at most. A fact that comes back to an earlier value is listed as a conflict. With `rezone`, a zone from the place replaces the recorded one and the moment stays the same, so the wall time moves; a Timeline export's zones fill in the zone of a photo that has none.
- **Pairs are one picture.** A RAW and a JPEG of the same name, a Live Photo's still and video, and an original RAW with its exports from another folder of the same run (by name, then by capture time and camera) get the same facts. Where they disagree, the export's facts win. A RAW's Lightroom sidecar (`IMG_0001.xmp`) is read over the RAW and written too; a fix never makes one.
- **Sheets.** One row per picture, as CSV or YAML: `file`, `guess`, `taken`, `zone`, `town`, `state`, `country`, `title`, `headline`, `caption`, `alt`, `creator`, `credit`, `copyright`, `release`, `who`, `what`, `scene`, `rating`, `label`, and `also` (its paired files). A blank cell leaves a fact alone, a single `-` clears it, and several tags go in one cell split by `;`. `planSheet` reads a sheet back into the same plan an edit makes, so the app reviews it before `writeEdits` writes it.

### Items and records

The catalog's jobs (`newItem`, `listItems`, `showItem`, `setItem`, `switchItem`, `historyOf`, `listTags`, `renameTag`, `mergeTags`, `retireTags`) never need the original files and upload nothing. An item is named by its page path, such as `studio/albums/antarctica` or `lab/projects/coffee-table`, and its record is `apps/web/src/content/media/<page path>.yaml`: its numbered files, their facts, and a history of every run, newest first. Commit the record, and the site shows the change on its next deploy.

- **Items.** Albums (`studio/albums/`) and Lab projects (`lab/projects/`) can be made new, filled from a folder of their files; recipes, talks, papers and hosted posts get a record once their own file is there. A file's number is its address on the media host and never changes; an item's order changes only the order pages show them in.
- **Renames.** An item gets a new short name only before its files go up: its file and record move, and the record keeps its old names.

### Syncing

`planSync` works out what a sync of some files and folders will do and sends nothing; `sendSync` sends the plan. A folder's files are matched with an item's record by a fingerprint (of a picture's or film's pixels, or of a whole PDF or download), so this machine keeps no state of its own. A change to what a picture's or film's copies say (its words, place, tags, people or rights) sends new copies under a new version; any other change of metadata only changes the record. Only the pictures that pass the select rule go, with every film, PDF and download the item takes. Files go up four at a time, and the record is written after each one, so a run that stops picks up where it left off. `removeFiles` takes named files out; nothing else is ever removed.

- **Which item.** A run can name it. Otherwise each folder goes where its `.media.yaml` says (`to`: one or more items, each with an optional select rule; `skip`: file names left out), then to the item whose record shares its pictures, then to the album named after the folder, and a folder that matches nothing becomes a new album.
- **Which pictures.** The select rule, in Lightroom's terms: star rating, color label and keywords. The default is in [`select.yaml`](select.yaml) (3 stars or more, never keyworded `private`); an item can keep its own, a folder's `.media.yaml` can set one per item, and a run can set its own, which wins. A RAW's rating comes from its Lightroom sidecar, so export with Metadata set to All Metadata. A RAW never goes up: one with no export is listed with "export it from Lightroom". HEIC is turned into a JPEG with macOS's `sips` first.
- **What each picture gets.** WebP copies at 480, 960, 1600 and 2400 pixels wide (never wider than the picture), quality 82, and a blurred preview in the record. The copies hold what the site shows: the camera, lens and exposure, the time and its zone, the town, state and country, the title, headline, caption and alt text, who made it, the credit, copyright and license, the software it was edited in, and the tags (each Who, What and Scene path as a Lightroom keyword, and the people named). Nothing else: no GPS, serial numbers, owner's name, edit history, face regions or street lines. The record keeps the place at town level, with the town's center for the map.
- **What each film gets.** An H.264 MP4 at 1080p, and a 4K one for a film that big (never larger than the film), both starting to play before they finish loading, plus a poster from its first second and a blurred preview. The copies hold, in XMP, what a picture's copies do (with the camera and lens), and nothing else. An HDR film stays, with a note to export an SDR copy. Films need ffmpeg and ffprobe, which mise installs with the media tools.
- **What each PDF and download gets.** A PDF goes up as it is, with its page count, its size and a cover: its first page drawn by Quick Look on a Mac (`pdftoppm` elsewhere, or the one `MEDIA_PDFTOPPM` names) and copied like a picture. Any other file (3D, CAD, data) goes up as it is, with its size and media type. Each sits under its version, keeping its own name made safe: `lab/projects/bench/03/3fa9c2e1/bench-plans.pdf`. A talk's slides start out all rights reserved; papers and Lab downloads start with no license, as they carry their own.
- **Which kinds go where.** Albums, client galleries and recipes take pictures and films; projects, experiments and posts take everything; talks take pictures, films and PDFs; papers take only PDFs. A file the item doesn't take is listed and stays.
- **Cameras and lenses.** A record names each picture's and film's camera and lens as Toolkit does (`toolkit.yaml`, by `@markurtz/media-contract/gear`'s key, and each item's `exif` names), so its page links them there. A sync adds a camera or lens Toolkit doesn't list: a Canon body to Canon bodies, an action camera to Action and 360, a Canon lens to Wide, Standard, Telephoto or APS-C by its range; anything else is listed with the line to add. An album's `camera` and `lenses` facts are filled in from its files, the most used first.
- **Outcomes.** Each file is new, re-edited (new pixels), renamed, details changed (the record changes and nothing is sent), repaired (a copy the host lacks is sent again), same, or missing (gone from the folder, and left alone). A picture on the site that no longer passes the rule is listed, and stays until it is removed by name.
- **Gaps and releases.** A picture or film with no time, zone, place or alt text blocks its item's run unless gaps are allowed; one with no alt text then stays a draft. A picture that names a person (a Who tag outside Pets) with no model release never goes, gaps allowed or not.
- **Where it uploads.** With `MEDIA_DRIVER=r2` and the `R2_*` keys in your `.env`, to the media bucket; otherwise to `apps/web/public/media/`, to try a run. It refuses to upload from CI.
- **Client galleries.** A run to `studio/clients/<name>` sends every photo (unless the run or the folder's settings give a rule) to the private bucket: a grid size, a viewer size, the 600×315 share crop and the original, a zip for "Download all", and `gallery.json`, which keeps each photo's fingerprint. Nothing about a client enters the repo. New photos join a new dated delivery; a photo gone from the folder stays until it is removed by name, which deletes its files at once, and a removed photo's id never goes to a later one. A photo's identity is its name and pixels: same pixels under a new name is renamed, new pixels under its name is re-edited (and a film loses copies its new version lacks), and a photo sent before fingerprints were kept is sent once more. A film named like a still (a Live Photo's video) and a file over 4.9 GB, too big for one upload, are listed and stay. Galleries take pictures and films (1080p and 4K copies, sized from the poster, played in the portal's viewer through byte-range requests). `dev` works on the dev bucket; without `MEDIA_DRIVER=r2` galleries go to `tools/media/.clients/` (or `MEDIA_CLIENT_DIR`), with KV in a file there.

### Client links and upkeep

- `linkGallery` makes a signed client link (downloads allowed or not, lasting some days or for good, with a note); `listLinks` lists them, live or not, with the shares each made; `revokeLink` stops one, and its shares, for good.
- `removeItem` takes a whole item away. A public item loses its record and its own file, and its copies wait for a clean-up; a gallery's links are revoked and its files deleted at once.
- `checkHosts` lists files a record names but the host lacks, and stray files no record or recent release uses (deleting them only when asked).
- Copies a re-send replaced stay on the host at their old version's addresses, which no one can guess: the live site uses them until the next deploy, and a clean-up deletes them 30 days after the newest release stopped using them. So a name taken out of a picture's tags stays in its old copies' metadata until then.
- `cleanHosts` deletes old copies 30 days after the newest release stopped using them, reading each release tag's records with git. A copy also stays while the deployed release (the highest version, as the deploy picks it) or any of origin's branches uses it, so an open pull request's preview keeps its photos. It deletes nothing while git can't tell what is in use: no repository, no origin/main with records, branches or release tags that differ from origin's (`git fetch origin --prune --tags --force`; checking needs origin in reach), or a release it must keep that predates the records. Deleting strays refuses for the same reasons.
- `fillRecords` adds what a record lacks and can get without the originals: previews from the host's smallest copy, map pins from towns, licenses by kind.

## Tasks

```bash
mise run test --block media                       # in memory, then the jobs on a copy of the repo
MEDIA_E2E=1 mise run test --block media --e2e     # by hand: the app in Chromium, and a sample gallery on the dev bucket and dev.markurtz.com
```

`format`, `lint`, `scan`, `setup` and `clean` do what they do everywhere; there are no other tasks.

## Files

| File                  | What it holds                                                                                                                                                                                                       |
| :-------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `bin/media`           | Starts the app                                                                                                                                                                                                      |
| `src/app/`            | The app's server: the API, its safety checks, the cache, the library, folders as stacks and their statuses, thumbnails, the job tray and watching                                                                   |
| `src/page/`           | The app's page                                                                                                                                                                                                      |
| `src/meta/`           | Fixing files: the fix in rounds, show, sheets, and the times, places, tracks (`timeline.ts`), pairs, tags and fields they share                                                                                     |
| `src/catalog/`        | Items and records: new, list, show, set, history, tags, client links, remove, host checks, clean-up and fill, and the records, items' own files, tag lists and Toolkit's gear                                       |
| `src/sync/`           | Syncing: the plan and send (`send.ts`), remove, folder settings (`settings.ts`), the select rule, matching by fingerprint, the records' files, `make/` (each kind's web copies) and `gallery.ts` (client galleries) |
| `select.yaml`         | The default select rule                                                                                                                                                                                             |
| `src/shared/`         | What every job shares: the `Job` and its input errors, words for lists and counts, jobs a few at a time, one long-running exiftool, and where client galleries live (`client.ts`)                                   |
| `src/storage.ts`      | Where files go: the R2 buckets, or a local folder                                                                                                                                                                   |
| `src/nightly-link.ts` | Mints the short-lived link the nightly check of dev opens                                                                                                                                                           |
| `tests/`              | Unit tests, the jobs on a copy of the repo, and a by-hand end-to-end run on the dev bucket; `tests/fixtures/` holds a GPX track and a Lightroom sidecar, and `tests/helpers/media.ts` makes the other sample files  |
| `.mise/`              | The tools' own programs (exiftool, ffmpeg) and the `test` task                                                                                                                                                      |

The site and the apps never import from here; what they share with these tools is in [`packages/media-contract`](../../packages/media-contract/README.md).
