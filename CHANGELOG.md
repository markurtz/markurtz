<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Changelog

All notable changes to markurtz are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> [!NOTE]
> Released sections are never edited. `[Unreleased]` may be written by hand, in any grouping. Write one line for each change a reader would notice, say it once, and put work inside the code in a line of its own: a list line over 240 characters fails the changelog check, a `**Breaking:**` line aside. The release pull request (`release.yml`) moves it into `## [X.Y.Z] - YYYY-MM-DD`; when it is empty, the release writes the section from the [Conventional Commit](https://www.conventionalcommits.org/) subjects since the last tag, under Added (`feat`), Changed (`perf`, `refactor`, `revert`) and Fixed (`fix`), with breaking changes marked **Breaking:**. See [DEVELOPING.md](DEVELOPING.md#releasing).

## [Unreleased]

### Added

- Studio's block of client galleries saved on a device is headed Your client galleries, marks each card Client gallery beside its lock, has one Forget for them all under the heading, drops a gallery whose link has expired or was revoked the next time the page loads (asked without opening the gallery, so it is not counted as a visit), and hands the keyboard on after a Forget
- the client Worker says whether a link still works without opening it (no gallery sent, no cookie, "last opened" untouched), for pages that only list the galleries a browser keeps
- `node tools/manage/src/old-data.ts` (with `--dev` for Dev) lists what is left from before v0.5.0 and changes nothing: client galleries whose gallery.yaml is in the long form, galleries sent before Screen downloads or HDR grid copies, and working links made before links said what they share

### Changed

- Site manager: every icon is named by the panel's one set; the table of older names and its second import path are gone, so a wrong icon name fails the type check
- Site manager: the form that adds a row has one reset and closes on Escape through the panel's shared helper
- Site manager: the words of the panel's shared parts sit in one words file, like every screen's
- the panel drops a picture state the tool never sends (a file that can't be read), with its mark and words
- the page's title and summary are typed through the same field as every other typed fact, where they had a copy of it
- the client gallery screens, Storage and Location history run their steps through one helper: busy while a step runs, a second press let go, a failure said, and nothing set once the screen has gone
- the panel's style sheets drop the rules of 41 class names nothing draws any more (the old picture grid, the row grips and their drop line, the include picker), and write three doubled rules once; a test now fails when a sheet draws a class the code doesn't name
- the panel's own screens are added from one table and every list of parts is sorted by one rule
- the panel's prompt to move old folder settings from `.env` without their folders is gone, with the mover it called
- the website's code is checked against the same JavaScript version as the rest of the repo (ES2025)
- the cooking script is four files (what the dock keeps, the timers, the shopping list and the dock itself), each with its own tests
- a photo's About panel opens and closes by the browser's own command buttons where it has them, as search does, and a panel the viewer brings in goes by an id of its own
- the Site manager never writes a RAW file: its edits always go into the XMP sidecar beside it, and the "RAW files" switch in Settings is gone, with the `writeRaw` line of the Site manager's settings file
- a RAW is joined to an export of its name only when the export is in the RAW's folder or one below it and the two share a capture time and camera; one with another time or camera, or with two originals of its name, stays a picture of its own and says why
- the page art's script no longer carries the loop and undraw it never ran: a picture plays once on screen, or once each time its card is pointed at, exactly as before
- the 87 page drawings take their shared code from one helper file and four kits instead of each carrying a copy, and each names its own section; every picture looks and moves exactly as before; the drawings together are 67 kB as sent, and their size limit drops from 160 kB to 80 kB
- Studio's map is titled "Studio map" with a description of its own where a search lists it, Home counts reports with papers as a role's card does, and a project with no badge says "Done" in lists as on its page
- the arrow keys of menus and tabs, a menu's place by its button, a download's start and the pause between several, a place block's pictures, a page's share target, an entry's address and the client page's routes are each written once
- Explainers and Notes are one page file, a country and its places are one page file, a photo's page and its embed page share their path list, and the text endpoints share one test
- the Share button copies through the same helper as every other copy button (its result shows for 1.5 seconds, as theirs does)
- the site's six ways of filling a {name} slot are one helper
- the site's style sheets write each breakpoint one way (range syntax; the cards' phone layout now starts at 600px like the rest), take the header's height and what sticks under it from two variables, use the radius tokens, and write the page-top drawing's fade once
- the justified-rows gallery component no page used is gone, with its styles, and so are style rules that matched nothing: a portrait caption, a second trail step, two reduced-motion blocks the tokens already cover, a view-transition block that could not apply, and repeated link-row and hidden rules
- 82 still drawings and the recipe placeholder hold each marker line once and place its copies, where each copy was written out, and the five placeholders draw their dots from one pattern: about 800 kB less in the repo, with the same pictures
- the page drawings' field keeps only the four row motifs and the one strength the pages use; seven unused motifs, two strengths and three values the drawing never read are gone
- the shared packages drop what nothing used: the icons' plain monogram file and the monogram's unused gradient, the content package's `slugOf`, and the testing package's `useLiveSetup`, `INTENTS` and `CADENCES`; a plain-record check, `isRecord`, is held once in `@markurtz/content/guards`
- infra holds each environment once (its host, both Workers and the client bucket) where two maps repeated it, and takes the two client buckets over in one looped import; no resource or address changes
- the kinds table says how each page's body is laid out, what a list page lists and which kinds Home shows, so the row rules no longer keep their own lists of kind names and folders; a path's slashes, a slug, a page address and a dated post folder are each one rule shared by the content package and the media records
- the page document's schemas are in two files, a client gallery's half and the site's, so the client Worker and the short form's reader no longer load the site's own blocks; `@markurtz/content/schema` exports what it did
- three design tokens nothing used are gone: the `h4` text size, the largest space (`--space-9`) and the in-out easing
- the nightly check of the live domains runs in Vitest with plain requests; infra no longer needs Playwright
- infra has no scan task: Trivy has no checks for Cloudflare, and what the account must hold is asserted by infra's own tests; `mise run scan` runs every other project's scan as before, and the Trivy pin is gone
- the client Worker's photo route is a file of its own (`src/files.ts`), one small function per kind of file it sends, with its tests beside it; the routes file only checks the link and refuses
- the client Worker and the client portal read the waits behind "try again in a minute, an hour or tomorrow" from the shared package, where each kept its own copy of the numbers
- an empty list's icon is the large drawing and a logo tile's stand-in icon the medium one, the forms made for those sizes; until now every icon on the site was the small, bold form scaled up. An inline icon also carries its level's own size (20, 28 or 48 px) before any CSS
- the client Worker takes its addresses and a token's shape from the shared package, the same ones the client page uses
- **Breaking:** the Site manager drops its first name everywhere. Its settings in `.env` begin with `MANAGE_` where they began with `MEDIA_`: `MANAGE_DRIVER`, `MANAGE_CLIENT_DIR`, `MANAGE_LOCAL`, `MANAGE_SITE`, `MANAGE_STAGED`, `MANAGE_GEONAMES`, `MANAGE_PDFTOPPM`, `MANAGE_FFMPEG`, `MANAGE_FFPROBE`, `MANAGE_EXIFTOOL` and `MANAGE_E2E`. The old names are not read: `manage` refuses to start while one is set, and says the new name. Its cache in each picture folder is `.manage-cache` where it was `.media-cache`, its cookie is `manage_key`, and a record's new runs say `Site manager: sync` (old runs keep their words). `PUBLIC_MEDIA_BASE`, `MEDIA_BASE` and `MEDIA_CHECK` are about the photos' own address and stay

### Removed

- the Site manager's one-time move of folder settings out of `.env` and `.media.yaml`: the mover, its start-up step, the `/local/move` route and the old save log's move are gone, and a settings file with a `loose` list or an old folder rule (`select`, `skip`, `take`, `subfolders`, `skipFolders`) is now refused, naming the key
- four Site manager routes the panel never called: the folder tree, the held-edit counts for every album, a town by name, and an album's details by route (the panel edits a page's details in its page file)
- the blog has one feed, RSS: the Atom and JSON feeds, their links in every page's head and on the Blog page, and their lines in llms.txt are gone

### Fixed

- Site manager: a rule value's count is no longer drawn under 11 px, a switch takes the same accent as every other tick, and a blocked strip's picture shares the strip's own rule
- Site manager: in Settings, grams typed with a thousands comma ("1,200") are asked again instead of saved as 1.2, and the page is read once, not twice, after a weight is saved
- Site manager: a closed menu's button no longer names a list that is not in the page
- Site manager: a question about a client gallery or link always opens with the focus on Keep it, also when the step that looked is still ending
- a typed field anywhere in the panel keeps words typed back to what the file held when the file changes first, as the title and summary do
- Escape answers the safe way in the panel's other questions too: a link to revoke or make, a look at tags or faces before it is written, what Storage found, and the waiting edits to discard, which opens on Keep it
- the Remove row question opens on its safe answer and closes on Escape, the focus back where it was asked
- Group by and Sort stay open while the arrow keys step through them, open on the choice that is on, close on Enter, and no longer run off the panel's left edge
- Escape from a box in the one-picture view steps out to the picture's name, where it closed the whole Pictures screen; Escape on the words tool's Apply closes the tool and keeps the selection, and what was typed stays as the selection changes; the Discard question opens on Keep
- Tags ticks tags of one group at a time, since a change takes one group, and offers the group's other tags to merge into
- "Open client galleries", pressed with the panel open, steps the panel to the list and keeps what it holds unsaved, where it drew the panel anew
- in the dark theme, what the pointer is over in the panel shows: its hover color is a step off the surface the panel sits on
- a client gallery that has gone is forgotten and has a way back to the list; a recipe card says when a later read fails; a time or a day that is none is shown as written, where it stopped the screen; Keep it live waits while a Take back runs
- the map draws no line for a single point between two gaps, and holds a group of pins together across the date line
- Details keeps words typed back to what the file held when the file changes first, and a field that was left keeps no caret to put back; an Undo's look closes on Escape, lists two like changes apart, and goes when the page has no album; a chip drawn with more than words is taken off by a button with a plain name
- Toolkit gear: a row changed outside the panel (an Undo, another window) shows, where edits held over the old one hid it; a thing that has the names a camera writes can't lose its name unsaid
- Tags keeps what was ticked and typed when a look is refused or left as it is; Faces' write button no longer names the site records; adding or removing a label says "Saved", and Escape from a label's rename gives the focus back to its Rename button; "Copied." is read out each time
- a page that needs a draft still to fill in stays out of Publish with it and says which draft, where Publish listed it as going and was then refused
- Storage says when it can't read where writes go, which is why its buttons wait; what a look found can't be put away while its run is on its way
- a hint's words can be reached with the pointer and stay while it rests on them, Escape hides them however they came to show, and a second tap hides them; in Changes, how photo edits are written is on a hint a key reaches, and a box that can't be unticked says why it waits
- a card's menu opens on its last item with the up arrow, is named by its button, and closes on Escape when nothing in it can be picked
- at Full, an entry a list page lists scrolls each side by itself, as a row's screen does, and nothing is outlined behind the panel; an outline moves before the next paint, not a frame after
- on a gallery's page two moves pressed in a row are each made from the page the one before left, and the way back from a row isn't kept once the page is off the screen
- in a window the panel fills, Astro's toolbar is hidden, where it sat half off the edge
- Needs you keeps its list shown while it is read again, where it emptied and filled with every change
- Start the panel again opens on the page's own screen, where it opened the screen that broke; the panel that says so is the panel's width
- a save over about 60 KB (a long recipe, say) is sent plainly, where the browser refused it outright; a clash whose answer can't be read is said as a refusal, not a crash
- keys that are part of a word being composed (an accent, a character picked from a list) are left to the input method: Escape and Enter there no longer step back, close the panel or open a search result; ⌘⇧K is the browser's again
- the page redrawn in place under a field waits for a redraw already out, drops an answer older than the newest, and leaves the client page's note be; a field already drawn gets its held keys at once, where they waited ten seconds
- typing put back into an email field no longer stops at the caret, and Backspace held over an emoji takes the whole character
- the panel started again on a page takes its old listeners off first
- in high contrast a pressed tool, a row or a live item a check fails on, and an open row each keep a mark; in Changes the page title and Undo take the panel's full press size, and why a page is held back is on a button a key reaches
- a client link's Revoked or Expired label is its words' size again, with no pointer
- buttons that start a look or a write keep the focus while it runs, in Storage, Faces, Tags and a layout's convert, where they dropped it to the page
- Faces shows a face's count as last read after a tag is written, a write that clashes with no reason given says its status, and a page named like the screen open on it shows both in the panel's head
- a client gallery just made opens saying "Reading…" while the list is read again, where it said the gallery wasn't here any more, and its page is no longer asked for with no gallery named
- Changes keeps the newest read's answer when an older read answers after it; Needs you reads the albums' pictures again only once the site's changes have rested a moment, where it read the whole library after every write
- the Site manager button closes the panel at the first press after Escape stepped back a screen with Astro's toolbar hidden; Escape on Take back's question no longer also steps back from History
- the outline on the site finds its element again after the page is redrawn in place, where it could shrink to a small box at the window's corner, and measures only when something moved instead of on every frame
- New's folder button, a disabled Rename and a guess offered under a fact have styles of their own, where they drew as bare browser parts; a length limit reads "characters at most"; a fact picks pages because its rule says so, no longer because of the words in its help
- a refused New puts the focus on the first choice when a group of choices is the problem, and on the folder button when the folder is, which now names its problem; the parts of one screen that read a page's steps together share one read
- a place set by hand is remembered with its town, state and country code, so "Used before" hands it back whole
- an entry's facts start again when its screen is shown for another entry, where the last entry's form and Saved line showed until the next was read; a role added, renamed or deleted shows in Written at and the Organization lists the next time a form opens, and a role with no title yet no longer blanks its name
- words typed in a list's row (lines, links, titles, table rows) and not yet saved stay with that row when another row is moved or removed, where they were written into the row that took its place or brought the removed row back
- a post has no Until field, which its rule forbids; a problem inside a group of facts is said at the field that holds it, once; a link that names a file number the page doesn't show says so and isn't saved
- a picture field stops saying what a staged picture lacked once that picture is taken off, takes the same file again after a failed drop, and ignores a drop that lands after a newer one; a note in the browser's storage that can't be read or kept no longer stops a field from drawing or the Site manager from starting
- a number box takes only a plainly written number: `0x10` and `1e3` are refused by the fact's rule where they saved 16 and 1000, and New sends an empty number box as nothing where it sent 0
- with the Site manager stopped, New, Duplicate, Rename, Delete and Copy row say why and can be tried again, where they stayed busy; a rename or delete that never ran no longer sends the next page load to the new address
- the tag finder closes after a tag is added and gives the focus back to its add button, as it does after Escape or a tag taken off; Enter takes the first match in the page finder too, and never while composing text; a tag written twice by hand is two chips; a choice written by hand that its list lacks shows as a chip to take off; the calendar opens on the day just typed, and where no calendar can show the visible date box takes the focus
- in Time and place each day's rows are a group under its heading, a place is said again where a new day starts, the day headings stay under tall camera headers, more cameras than fit scroll sideways, and the small text and buttons meet the minimum sizes; with no picture that has a time a line says so; Apply's hover counts the pictures it shifts; a guess not yet accepted still counts as a picture without a place
- every place picker offers the album's places and its guesses to accept, says a place set in an edit waiting as "Set by you", shows streets on its small map, and sets the picked result on a second Enter; Shift time's button reads "Set zone" when it sets one
- a named place with no town is no longer asked about again by Fill in, a place renamed is, and a point held as text counts as the file's own; a guessed time's edit is named "Time for …" with its own reasons; a place name given while the place service is out is asked for again later; the online lookups setting says when the service can't be reached
- the place picker waits for the country a place's pin is in before it can be set, and says that country in the line above Set place; its note that online lookups are out shows only for a search by words; Enter while composing text picks nothing; the online lookups setting keeps a name typed on Enter and when the screen closes; Location history says a folder for two files of one name even when a path has none
- a camera whose clock the location history proves wrong is no longer what the other cameras' clocks are read against, and a camera agrees when it shares its moments with any trusted camera
- on the place picker's small map a dragged pin says its point once, a press on the pin with no move leaves it where it is, and the map holds still for a point chosen on it; a place that is a region alone counts as a place and can be cleared, and a region named as its country is said once
- a map open while the theme is switched is drawn again in the new theme's colors
- a guessed place's name is drawn as a name, not as a point, and a place name with " · " in it stays whole; a map group gives every picture it counts, and pins stacked on one spot say the same count whether some are selected or not
- a Toolkit group named with a number alone is refused with the reason, since its place in the order couldn't be kept; a change to one group writes that group only
- Location history stays busy until its list is read again; the online lookups setting can be tried again when its first read fails, its account name can be changed while lookups are off, and two quick changes are saved in the order made
- the place picker's results are a list a screen reader follows as the arrow keys move through it; a failed online search keeps the places found on this Mac; "Replace GPS" is offered once the place chosen differs from a picture's own GPS; and Escape in a day's Shift time or Set place form closes it, the focus back on the day's menu
- on Home, a run of cards by rule with no limit is said and picked as the three the site shows ("Up to 3 of the …", "Left empty, Home shows the newest 3."), a single page card reads "1 page", and a new section says it needs pictures when none on the site has a place or tag
- Choose's grid no longer fails to draw for a picture the site holds with no keywords; a film with the focus keeps the arrow keys to seek; the picture list keeps its arrow keys, Home, End and Escape after it changes between a table and rows, and a narrow panel no longer shows the table for a moment; ⇧-click selects the whole run
- web copies made in the background always say which edits wait, so edits discarded a moment ago can't come back from the list on disk; a newer change still gets its run after one fails, an album switched mid-run keeps its own edits, and opening an album whose copies are current makes none again
- a time or place cell shows what a fill filled beside the file's own part (the zone it found, the town it named), and a place or time you cleared stays cleared instead of showing a guess
- Folders: a Detach that was refused no longer says the folder is gone, a refused "Attach again" keeps its offer, picking only folders already attached writes nothing, another album's question and undo don't carry over, and no folder is asked for while old settings wait to move
- a picture on the site whose waiting edit cleared what the site needs is blocked in Check; a ticked picture whose file is gone can be unticked; a picture only the site has says its camera; a time written with a T keeps its clock; an empty place name no longer hides the town
- the focus goes back to the control that opened the place picker once, instead of being pulled back there for ten seconds, and a picker put away with nothing changed keeps nothing
- in the Site manager, quick changes to a page one after another are each made from the page as the change before left it: two covers ticked, two pictures ticked into a section, a rule added then one taken off, words added inside a section, a split of Everything else and a new part of the page no longer drop or misplace the one before
- a section's From and To are checked as typed (a real day, month, year or time, the end not before the start) and said beside the boxes, instead of written and refused later; a count of cards that is no whole number above zero is said and left unwritten, as are a "more" link's words or address the link can't hold
- a section renamed in the Site manager takes the rows placed by its id along, in the same write
- a new section on a page laid out by time picks its pictures by a day, place or tag they have (a client gallery's too), instead of a Scene guessed from its title that no photo had, which stopped the next Send; places and tags to pick come only from pictures on the site
- a section's rule by place counts a picture's own place name and its camera, and reads held edits everywhere a rule, a sort or a suggestion reads a picture
- a page's pictures that can't be read say so with Try again, on Layout and cover, a section's screen and a new section, instead of "Reading the pictures…" forever; they are read once for the page, and again when pictures change
- on a page laid out by time a section's card no longer offers Move, as its screen already didn't: its pictures' time is its place
- a list of entries in the Site manager is read again when its filter changes or content changes, drops an answer that came late, keeps its search, filter, sort and open entry across the site's reload, and is named for a screen reader by its kind's label (Projects, Posts); "Not found" no longer flashes before the pages are read
- a run of cards by rule can't be switched to a rule with no kind, shows "Up to N" when it has a limit, and its door's words are written to the door they were typed for
- a screen's kept state belongs to its row (another row's screen no longer starts with it), survives a browser with no room to keep it, and a focus kept for after the reload is taken once
- the buttons on a held mark say which words they confirm or remove, the page's Add button says "Add to the page" where it adds more than sections, and a page that takes no rows and has no pictures shows no empty Body group
- a client gallery's route of places runs in the order its photos were taken, as the site's does, not in the gallery's own order
- a hosted post's place blocks, a section's own picks and map, and pictures nothing names now show, since its body is laid out by the same composer as an album; a section title with Markdown characters in it is a plain heading
- a photo in a hosted post or experiment has its words for screen readers (its record's alt text, else its name); before, every such photo had none
- Escape on an open Share menu, toolbar Filter menu or list filter panel closes only that, not the cook dock under it as well
- a recipe's and the cook dock's Copy list buttons say "Copy failed" when the browser refuses the copy, and "Copied" on the button when it works; before, a refused copy said nothing
- a page's data for scripts and search engines is written one way, so text with `</script>` in it can't end the block early; a page's address in link previews is the address search engines are given; the missing page's search box shows only when the search can run; and the site's name in its install card comes from the site settings
- counts of one read as one: 1 album, 1 country or region, 1 item on a shopping or materials list and 1 file in a download; a removed filter's button says Remove filter and its name
- a filter menu's groups are named groups instead of headings out of order, an outside link on a Home card, a compact card and a post's first-ran line says it leaves the site inside the link, the phone menu is a navigation landmark, and profile and video buttons that leave the site carry `noopener`
- the Posts list has its own words when empty, keeps its feed links and Subscribe there, and no longer links to itself; a recipe's intro is rendered before the page is drawn
- a very small scaled amount in a recipe reads ⅛ instead of 0, and a time just under an hour reads 1 hr instead of 60 min
- cooking timers that end together are announced together, a timer said twice in a row is said again, checks and timers changed in another tab show at once, and a dismissed dock leaves no gap at the foot of the page
- the dock's Remove button is a full-size target and a long status line is cut with an ellipsis; the footer is one column at every width; styles that repeated a browser default or another rule are gone
- the dev server reads a burst of saves once and one read at a time, keeps the problems it had when a whole read fails, ignores a file that went away mid-read, and no longer takes a folder beside the content folder for part of it
- a paper's citations are matched by its whole title words with any HTML code in the title read as a break, the closest title winning; a repository whose stars could not be fetched counts by its stored number; a related card keeps the part of the page its address names; and photos on a page's map are ordered by the clock where each was taken
- the search, the image library, the recipe parser and the Markdown plugin are runtime dependencies of the site, so the license scan reads them; two unused test libraries are gone; and the stored star and citation counts carry the day they were fetched
- Home's, the lists' and the section pages' own rows follow the drafts setting, so a preview that shows drafts shows them in those rows too
- a post's "first ran" address must be a web address, a recipe's video must be a YouTube id and a recipe's source link must be a web address; each now fails the build with the page named
- HDR photos in a page top's slides, and the cover behind them, show in HDR on a screen that can
- a page drawing always settles before it is undrawn, a drawing whose page was swapped out by a tab is let go, and a drawing beside a page's title replays when pointed at
- Home's monogram rests in ink and unmoved once signed, and the five moving page-top drawings use the light theme's marker color in light mode
- only a post hosted here is an article in link previews (the Explainers and Notes lists said so too), and a film's preview states the size of the copy it plays
- a page's prose is rendered again only when the page changed, and the script every page loads has a size limit of its own
- a list page with a row before its first section, and a section with two links after its cards, now fail the build with the page named
- the dev server's problem page is filed under Home, a paper's, talk's, role's or software entry's list, and a recipe, experiment, guide or cup weight problem costs only its own pages
- a `[confirm …]` mark keeps the space it had and gains none, marks in a script or a style are left alone, and a recipe's data for search engines carries no held marks and names its video's thumbnail
- a map with no pins shows the world, a media host that is not a web address is said so, and a preview whose file could not be read is read again
- a long year on a timeline no longer takes 12 MB to lay out, and region outlines off the map or too small to see are not drawn
- Home tints every second section it draws, also when a row is skipped, and held marks show properly in Home's section titles, chip tooltips, a photo's caption and a talk's speaker
- a table in a post stays a table for screen readers and scrolls in a box of its own, and the privacy page's table style no longer reaches post tables
- the previous and next arrows under a photo sit on the title's line, and the two links stack on a narrow phone
- the page behind a dialog or the cooking sheet stays put while it is scrolled, with no sideways shift
- a client page's timeline is measured again when it shows after a town was picked on the map, a hidden timeline is not read on each scroll, and a section that runs into an unnamed part is named by the part that has a name
- one broken saved gallery in the browser's storage no longer stops Your client galleries from showing, and a saved gallery's card is no longer taken for a set of photos by the photo viewer
- back while a search waits shows the list the address names, a filter value with an equals sign can be removed, a tab opened with Ctrl or a middle click opens in a new tab, a link into a hidden part shows it, a pin with no album no longer adds to a count, and `_word?_` is emphasized in a gallery's words
- a finished page drawing is no longer measured on every frame it holds still
- an album named for a place that has a page links there from its first chip, and the Plans filter counts only projects whose plans can be opened
- the dock on a project guide adds another from Projects and lists materials, and the Projects list keeps the dock
- one photo left by a client page's filters reads "Share this photo", copy buttons say the result to screen readers, picking out a recipe step's words no longer crosses it off, Toolkit's Clear keeps the keyboard, and a film preview that can't play shows its still again
- a recipe's tools link to Toolkit where Toolkit shows them, and a film card with no length no longer reads a comma to screen readers
- a page from the dev server no longer states its length from before its footer line was filled, and a content problem page is sent as it was drawn
- a blog list with no posts keeps the line and the buttons its page gives the header
- Tests: the dev server test keeps its copy of the page it breaks under this checkout's own name and puts it back when the file ends; the page-top drawing test fails if its hold stops matching the scripts; the tag filter is tested through the page's own script on markup the page tests pin; no interface string family is exempt from the unused check; the sitemap is read as addresses; the style checks read every stylesheet and the reduced-motion tokens
- a new draft experiment that has a media record no longer stops the site's build: a build leaves the draft out and no longer calls its record a stray
- a page a tab band brings in loads the drawings no earlier page showed, so Studio's album cards draw after a switch from Map; a section's first page no longer loads every drawing its other pages might need
- a visitor who asks for less motion sees the still drawings in both themes: a page top's and an edge picture's black ink turns white on the dark theme, and a card's near-white ink turns dark on the light theme's white card
- a recipe finds an ingredient's cup weight whatever the case of its name, so "Flour" in a step uses a weight saved as "flour"
- `/lab`, `/studio/albums` and `/studio/places` without their last slash go on to their pages like the forms with it, where they gave a 404: `_redirects` lists each address both ways, a renamed item's old address too
- the recipe reader reports a YAML mistake as a content problem that names its file, skips hidden and stray folders, stops on a recipe folder that has only one of `page.yaml` and `recipe.cook`, and refuses a time with other words in it or of no length; a number in a step's words keeps the space before a unit that is a word ("30 minutes", where pages showed "30minutes")
- the client page's map no longer leaves its old drawings listening after each filter change, and a drawing that was waiting on the country outlines can't come back over a newer one that found no towns
- an album or project page's toolbar works on a written page (it stopped the page's script before), gives each tile the width its new order calls for, keeps the Jump to line's mark on the part in view, and hands the keyboard to the next active filter, or the Filter button, when a filter or Clear goes away with its own press; the page's map groups and steps through only the places still showing
- Download all tells a screen reader how many files are coming each time it is pressed, and leaves the keyboard on the Download button
- the photo viewer closes a More or download menu left open as it moves to the next photo, and closes a photo's About panel with itself when Back closes it; a click outside the More menu no longer pulls the keyboard back to its button; a client's download menu closes from its own button instead of opening again, and a new-tab or middle press on a choice for a set of photos does nothing
- a film that has no file yet is told from its record, not its key, so a film in an album gets the film placeholder; its tile opens no viewer, links to its page when it has one, and its poster's description carries no held marks
- Site search no longer finds a page by its controls: the Share menu, the cook dock, filter panels, the Toolkit's hidden banners, Studio's saved galleries, the blog strip and the "Studio /" parent link are kept out of the index
- a printed list page keeps its year and group headings; only the Professional page's year rail is left out of print
- a click beside a photo in the viewer closes it: the photo is as large as it shows, not the whole frame
- `mise run <verb>` fails when mise can't list the tasks or no project has that verb, instead of passing having run nothing, and a flag's value (`--target`, `--sarif-dir`) reaches every project; the Site manager's end-to-end tests fail when they can't be listed
- a test's copy of the repo has its own `node_modules`, so an install inside it no longer breaks the checkout's
- `mise run setup --settings` fails when GitHub refused a write or the token may not change a setting, and says how many were not applied; `mise run scan --settings` reports labels, rulesets and environments that only GitHub has, checks `settings.toml` more closely, and counts only Renovate's own dashboard issue
- a release whose code can't go live with either its own or the live content fails, instead of deploying nothing and passing
- a forced release version must come after the last release and not be tagged already
- a patch release's changelog section is carried back to `main` once, in version order, and the changelog check allows a patch on an older line to be dated after a newer release
- a waiting release, deploy, scan or failure notice is no longer dropped when a newer run queues behind it; production deploys from a release and from content share one queue, the nightly deploy to dev waits for CI, and checks started by hand on the release pull request's branch replace their older run there
- the release pull request opens when a release's notes run longer than a pull request's description can hold: the description is cut at a whole line and says the CHANGELOG has the rest, where GitHub refused it and no release PR opened
- the yearly policy review looks for this year's issue only, and a passing run with no open failure issue no longer lists its jobs
- a second Publish on the same day keeps the pages the day's open pull request already holds, and names them all in its title and list; a page put back here leaves it. A file main changed since it went into the pull request is refused, with what to do, and nothing is sent when what the pull request holds can't be told
- Publish sends each file exactly as its checks read it: one that changes while Publish runs stops it before anything is uploaded
- Publish first writes the picture edits waiting on the pages going, after listing the photos, and stops with the edits still waiting if one can't be written; a page with only edits waiting no longer reads as nothing to publish, and Undo all is offered only when a file differs
- a Publish already running is followed in a second window, a second press starts nothing, a failed read of its progress is said and tried again, and a Publish that History couldn't note says so
- Add a link never takes an existing link's place, and two links on a page can't share a label
- facts that only pass together (a repository or an account, a date and its end) are written together, and the Site manager refuses a page write the site would refuse
- deleting a page from its menu keeps it in the trash, and Activity puts it back; a page's ticked pictures and waiting picture edits follow a rename and go with a delete; a rename or delete that fails partway puts back every file it changed; a folder or hidden file inside a page no longer stops Rename, Delete or Duplicate
- a file dropped on a page that the page refuses is not left ticked
- a client link reads "Couldn't check if revoked", with no address to copy, when the revoked list can't be read, where it read as live
- a write that fails keeps saying so in the foot until that field is written, and a title or summary the file doesn't hold counts as not saved
- Search says why the pages couldn't be read, and how many it shows of those it found
- an album in a folder that can't be written (a read-only card, a full disk) is read uncached, with its thumbnails kept in the system's scratch folder
- a library folder that is away at launch, or can't be watched, is looked for again every few seconds and watched once it is back, and no longer stops the others being watched
- a location history file that can't be read is refused with its reason, Fill uses the files that do read, and a read under way is not reused once the file changed
- a launch key with an accented character is refused, where it gave a server error
- the running jobs at the foot show when the panel part starts after the news stream opened, a jobs list that was refused is asked for again, news that arrives while the list is read is kept, and Stop pressed twice asks once
- in high contrast, an unticked box shows no tick, and ticked boxes, picked choices and chips, and missing fields are marked with the system's colors
- copying a client link says it couldn't when the browser has no clipboard
- the Privacy page says what the client Worker keeps (the day each gallery link from me was last opened, and nothing else), that the gallery cookie goes only to that gallery's addresses, and that build guide progress is kept in the browser too
- three talks carry their real days and links: the TechEx panel is June 5, 2025 and links the post itself instead of a short link, the YOLO Vision talk is the event's day, September 27, 2022, and AI Reality Check is October 14, 2024 with its host split from the venue
- a recipe swap can give its own amount (fresh marjoram for sage is 1 tbsp, not the sage's leaf count) or leave the ingredient out, which strikes its name, hides its amount and takes it off the shopping list; a yield of one names the thing in the plural once it grows ("2 loaves"), and a can becomes cans
- every recipe carries its diet labels, nut-free included, and a test stops one with no diet line; cocktails measure in fl oz, so metric shows milliliters; cheeses, rice, quinoa, panko, peanut butter and the brine's kosher salt have a weight for metric; the sourdough flatbread's starter is 150 g, which is its 2/3 cup; seven prep times count their soaking, chilling and marinating; rice and beans are a group of sides
- the patents list each inventor, US 11,195,095 has a link, US 11,797,855 says it continues it, and the application links Google Patents instead of an unofficial mirror
- Home and Blog describe the posts that are there, Studio says which camera shot most albums, Colophon says what license client gallery photos carry, Privacy gives its review date, and the Lab, Studio and default share banners use the sections' current names
- the Projects page's Status filter offers every badge a project can carry, where its one value matched no project
- pão de queijo's blending step and broccoli rabe's ice bath have timers
- the Antarctic islands on the map belong to Antarctica, instead of a region named `ATA+99?`
- every palette color in `tokens.json` has the `components` the token format asks for, and the generator stops on one that disagrees with its hex
- the Site manager says "an album's", not "a album's", when a name is another kind's page path
- DEVELOPING.md describes the Site manager as it is (ticked pictures, Show on the site, Settings then Faces, a record's last ten runs, a link's sharing rights), lists the environment variables it left out, and no longer carries the 0.1.0 launch checklist or the move from GitHub Pages; `infra/README.md` says how to make a meant change, handle drift, update the provider and rebuild a lost state
- the Colophon names its heading face Inter, as it names the other two; NOTICE and the rights notice use US spelling
- the repo's rule tests read every project's files: the test layout, the import rule and the client script check matched no file under `apps/`, `packages/` or `tools/`, and a tracked file deleted but not yet staged no longer crashes them
- the dry-run rule sees a workflow step that writes through a function of `.github/scripts/`, and `deploy.mjs note`
- formatting or linting a folder by path (`mise run //:node:format apps/web/src/`) leaves the vendored art scripts alone, and `--changed` holds when paths are given
- the nightly check of dev's client portal makes its link in a job that keeps no sudo and no cache, and opens it, sealed, in the job that runs the browsers, which holds neither the deploy token nor the signing secret. **Set `DEV_LINK_KEY` in the `cloudflare-dev` and `dev-check` environments** ([.github/SECRETS.md](.github/SECRETS.md))
- the Playwright browsers have a cache key of their own, by the set a job installs, so a browser job no longer downloads them on every run after a lockfile change and other jobs no longer unpack them
- the map's country and region outlines are recorded as Natural Earth's public domain data, not as the project's Apache-2.0 work, and `NOTICE` names Natural Earth and no longer cites the MIT License, which covers nothing it lists
- a production deploy stops when its checkout has no release tag or no `origin/main`, and when it is paused or off `main` with nothing known to be live, instead of building `main`'s own content as the site
- the deploy script no longer supports a release in the site's first layout (`out/`): every release it can build has the site in `apps/web/`
- a deploy read or note that GitHub refuses (400, 401, 404, 422) fails at once instead of after five tries, a changed page with no title is only asked to answer, and the check after a deploy says when nothing was deployed
- a page's dates and a photo's capture time refuse a day the calendar doesn't have (`2023-02-30`), an hour past 23 and a minute or second past 59, with one message each; a film's length refuses seconds past 59
- a page's links are found, checked, renamed and removed wherever Markdown puts them (reference links, `href`s with or without quotes, autolinks, and the text of cards and Toolkit items), and never inside code; removing a page keeps the pictures its links wrapped, and renaming one no longer rewrites links to pages whose address only starts the same
- `page.yaml` refuses a fact the page makes itself (`intro`, `sections`), more than one of `after`, `before`, `time` and `end` on a row, and a section id a map already uses; a page saved after a section is removed no longer keeps places for it
- a shared set of a client gallery keeps a timed note or place only when the part of the day it sits in is shared, and blocks with no time sort last instead of first
- a hand-picked card to an address that is no page of the site (a typo, a post's public address) fails the build, instead of showing as a page named by a missing word
- `site.yaml` refuses a label listed twice, and a renamed label is rewritten in one-line `swaps` and `weights` too
- a client link is refused at signing when it could never open (a share with no parent, an expiry that is no whole number), and a signature is read in its one spelling only
- a camera's first model is named without a Mark (`Canon EOS R5m1` is `Canon EOS R5`), a Toolkit address keeps accented letters as plain ones, and a download's name never ends in a dot
- a share a client deletes stops opening and leaves "Links you've made" at once, instead of up to a minute later
- a film in a client gallery answers an unchanged copy with a 304 and reads storage once, and a film replaced while it plays is sent whole, never as a piece of the new file under the old one's size
- a client gallery whose `gallery.json` is cut off or not a gallery is refused like a missing one, instead of answering "Something went wrong"; photo requests that arrive together share one read of it, and opening a gallery no longer waits on the note of the day it was opened
- a share's chat preview shows the picture its page opens on, says its size and what it shows, and calls films films; a share whose photos have all left the gallery is no longer listed, and a client link that may share nothing costs no listing
- `mise run serve --block api` no longer puts the dev signing secret on a command line
- the egress firewall starts through one action, first after checkout in every job on a runner of its own, with one retry rule (two tries, 15 seconds apart) and its hosts from `egress-hosts.txt`; fourteen pasted copies with two different rules are gone
- a workflow's failure notice is one called workflow, `ci-failure.yml`, on the small runner; the deploy's waiting notice and the `Network` check run there too
- a pull request's `Infra plan` and `Released code` jobs start only when `infra/` or content changed: the paths are detected once in the first job, and the plan's environment is entered only for a trusted change
- the build's upload takes the project's folder from the setup action, so a project outside `apps/` can build
- a pull request's `block:*` labels come from `.github/filters.yml`, the list CI reads, through the report script; `.github/labeler.yml`, a hand-kept copy, and the `actions/labeler` action are gone
- `--block`'s help no longer names projects by hand, which three places listed differently; a wrong name still prints the real ones
- a content deploy queued behind another builds nothing when its commit changes no content since what is live, a leftover `release` folder in the scratch folder no longer stops the next build, and a pull request's try build removes its worktree
- only a version tag (`v1.2.3`) is a release to deploy: a tag such as `vnext` is never built for production
- a failure on a release branch keeps an issue of its own, so a passing `Release` run on `main` no longer closes it
- a release with nothing to note writes an empty section without extra blank lines
- the security insights file lists trivy, which scans `infra/`, and a test now checks that every scanner a `scan` task runs is listed; `SECRETS.md` says `main.yml` reads `SITE_WORKERS`, and a test checks each row's workflows
- deploy and maintenance summaries say "1 file", "1 held fact" and "already exists"
- after a tab switch (Studio, Lab, Professional, Blog) the header's border follows the scroll again, and the photo viewer, a page's Share menu, Download list, part tabs, Toolkit view and search box work on the page brought in
- album, recipe, post and client gallery titles print dark on white instead of faint, without their cover, buttons or related strip, and the status colors print in their light shades from the dark theme
- the site search box shows keyboard focus; the Filter count, a made link's download status, tag headings and map pins on hover, year headings and unavailable jump links meet contrast; focus rings and color dots survive a forced-colors theme; a jump link shows a held label's mark instead of its raw brackets; and the client download menu hands the keyboard back to its button when dismissed
- site search says when it can't load instead of staying on Loading, and tries again on the next search; an emptied box no longer names a removed result as active; and a drag that selects words in search or an About panel and ends beside it no longer closes it (Safari)
- the build fails when Studio's tag results can't be read for the search index or Pagefind reports an error adding a tag or writing the index, instead of dropping tags from search; a tag's address is escaped
- the client page: a second link pasted while the first loads is the one shown, and Retry opens the last link once; a tick no longer lays the whole gallery and map out again, the search waits for a pause in typing, and the scroll is followed once a frame; the covers play once and wait while the pointer or keyboard is on them, as an album's do; the tabs agree with the panels after a gallery with no map, and Sort is off on a page loaded at the map; Back to the gallery returns to where it was scrolled; Delete's question goes after a few seconds or when the button loses focus, and a second press sends no second delete
- an album's cover slideshow stays held while the keyboard is in it after the pointer leaves
- `PUBLIC_MEDIA_BASE` in a local `.env` file moves download links (PDFs, slides, plans) to that host as it does photos: the site reads the media host in one place
- the client portal and shared links allow no YouTube frames or thumbnails in their security policy, the embed pages' policy has no stray spaces, and the private pages are listed once for the search, the policies and the sitemap
- the footer's license line finds a page's photos and films by the media contract's own file names, so a change to the names can't quietly drop "photos" from it
- the list of what the site's content is made of is written once, for the build and for the tools that read the files, with a test that both give the same content; a photo's page no longer works out every album's tags again
- the site's unit tests stop on a content problem as a build does, where they held it for a page as the dev server does; the dev server is told apart in one place
- a test's copy of the repo reads `pnpm-workspace.yaml` with Windows line ends, comments and `!` exclusions, and fails by name on a `packages` list it can't read; a fake command is made in a folder that isn't there yet, and tests of the shell helpers no longer need the caller's git identity
- the design tokens' generator refuses a color that is no six-digit hex and a space that isn't in pixels, checks that the palette colors its shadows and focus rings name exist, and `--check` formats with the repo's own settings in process, on any machine
- `mise run build` never plans the Cloudflare account: infra's build only checks its files, offline, whatever credentials the shell holds; `mise run //infra:plan` and `apply` name every missing variable at once, refuse an account id that is no id, pass no other AWS setting of the shell to the state bucket, and never rewrite the provider lock; an applied plan is deleted
- the plan check reads `expected-changes.json` from any folder and refuses one that is not `change` and `destroy`, each a list of addresses, where a string in place of a list let any destroy through; a plan it can't read fails in one line, and a resource moved in the state counts as something to apply
- the site's domains and the client Worker's routes can't be removed by a plan, like every other live address; each zone says it takes no mail (a null MX); a project download that isn't there is no longer answered as a file to save
- the Workers' config and the account's OpenTofu files are compared: the Workers' names, the client buckets, the KV namespace ids and the paths the client Worker answers
- the nightly check of the live domains covers dev's client paths, plain http on every domain, the whole HSTS value and `nosniff`, and the media host's download rule, and follows no redirect to pass
- an icon name every object answers to (`toString`, `constructor`) is refused like any unknown name; `icon`, `iconUse` and `glyph` take the typed names, and a glyph is a drawing or a brand's outline, never both
- the icon gallery (`/dev/icons/` in development) filters by name, other name or tag, copies an icon's tag on a click, and switches between light and dark
- adding or removing a tag on several selected pictures at once keeps each picture's other tags: Save originals and Publish no longer replace that whole tag group on every one of them with the first picture's
- a photo rejected in Lightroom (a rating of -1) no longer crashes the Pictures screen
- a picture's time can be typed, to the hundredth of a second, so a picture with no time can be given one; Enter or "Set time" sets it, and a shift keeps a file's hundredths
- picture edits waiting for Publish are no longer lost when a save fails, the page is reloaded before they were read, or another window changed them
- a new client gallery's photos can be ticked, so it can be sent
- Save originals takes off only the edits it wrote: one made in another window while it was open stays, a failure on the site no longer brings written edits back, the pictures the site couldn't stamp are named, and edits that change nothing can be cleared
- a time typed to the second lands on a file that has hundredths, a place is read back after it is written, and two edits of one picture are one write and one undo
- renaming or merging a tag that is on pictures but in none of the site's lists keeps it on them
- a change that is refused (Dev is on, a bad name, a folder already there) is refused before anything is written, for tags, an item's facts and name, New, and a staged picture's delete
- a client gallery's send is taken up where it stopped, Stop cuts off a film's encode and a zip, and the panel no longer freezes while a zip is made; "Download all"'s zips are filled from the downloads just made
- a delivery, a new entry and New's date use this machine's day, not the UTC day
- a gallery photo gone from its folder whose hosted files were deleted no longer says it has a print file or an HDR Share download
- a client gallery's details and layout no longer refuse each other's edits as changed outside
- a lens for the smaller EF-M mount files under APS-C, and an extender under no focal length; a Timeline's long stay is found after shorter ones; a branch and a tag of one name are compared apart
- the Pictures screens draw the cover star, group headings, long cell values, Discard and the folders list as designed
- the build's unused-style check reads every class family, nested rules and `[data-*]` selectors, and counts a class as used only where code names one (a class value, a `classList` call, a selector), not because its name is a word in page text or in some other string; the color check reads custom properties, background images, `color()`, colors inside data URIs and the styles in SVG files, and runs when only a shared package changed
- the Sort menu's label can't overlap its value at any text size, and its arrow follows the theme
- a Studio card carries its title and link once, and the link on the photo keeps what the framed one has; an album with no photos yet says so on its Timeline, and the tab counts only photos the timeline shows; a guide's tool links in the Build dock work from any page; a page with two maps no longer shares their shape ids; a new drawing with no group draws on the plain field instead of failing
- a place page links a photo it can't find in its album to the album instead of to its first photo, and the build reads each list's, album's, timeline's and Toolkit's look-ups once
- a recipe's More recipes and a project's More from the lab show the ones that share a tag, then its course or type, newest first, instead of the same first three on every page
- an experiment can have photos: its media record is checked against it, its first cover is its link preview, and the build no longer refuses the record
- a pull request that changes content alone no longer runs the Site manager's browser tests, or the joined tests unless the client pages' content changed, and its `Released code` job installs packages once, in the release's worktree
- the release script reads `BREAKING CHANGE:` only from a commit's footers, so the words in a pull request's description or a code sample no longer bump the version; it keeps an annotated tag on a rerun, takes the highest version `HEAD` holds as the last release, restores a missing `[Unreleased]` link, and reads a heading on the file's last line whole
- the weekly list of runs that failed to start is one issue: another run in the same week adds only the runs it doesn't list yet
- a bot's pull request titled `content:` is held to content alone, as anyone's is; the yearly policy review counts only the workflow's own issue
- the network report warns when it can't read the host list or write its file instead of misreporting or failing the job, and no longer records counts nothing read; CodeQL's job, whose firewall only logs, ends with that report
- CI ties a block to a toolchain only where a task calls it (`//:node:`), not where a script imports a `node:` builtin; a change to `.github/filters.yml` or `.github/egress-hosts.txt` runs every block
- the nightly dev check runs only when dev's site deploys too; the pull request report's firewall lets GitHub's hosts through alone, and finds the pull request by its branch
- the CodeQL failure issue is `ci-failure: Security (codeql)`, not `(weekly)`; the pull request template asks for `mise run check` once; `waiting-on-author` no longer promises a stale rule
- `mise run test --int`'s local proxy and act's cache listen on one address the job containers reach (the loopback on macOS, Docker's bridge on Linux, or `ACT_BIND_ADDRESS`), no longer on every network interface, and a proxy that dies under a run is named
- the README tables list every project's task that extends a shared template beside a helper, read each mise file once, read an action's description as YAML, and refuse an unknown argument instead of writing; `--todo` reads the managed tables only
- `mise run test` with two level flags stops instead of taking the first, and `--changed` works before the first commit
- the scan task reads its reports with a typed Node helper, so it needs no Python; the license scan fails with one line when pnpm prints no JSON, and says when a filter had nothing to check
- the tooling README's recipes name the lock run, the host list and the task list test, and the task comments no longer describe MDX posts
- Renovate reads the Cloudflare provider's pin in `infra/versions.tf` and the mise version the setup action installs, and its config no longer carries auto-merge keys that nothing turned on
- an environment's `prevent_self_review` without a reviewer is refused by the settings check: GitHub keeps it only inside the reviewers rule, so it read as drift after every apply
- a network report that is JSON but no object is skipped with its name instead of stopping the check
- act's stand-in addresses keep the trailing slash the real variables have, and its secrets file says why it lists none
- the root no longer lists the tokens package it never imports
- a GitHub write that answers with no body reads as none in the settings task
- an act job stopped at its time limit takes everything it started with it, as does Ctrl+C, and a job whose own exit status is 124 is no longer reported as timed out; each act job gets a free cache port of its own, a `git` that can't list the files fails the run, and only `.json` samples and `.yml`/`.yaml` workflows are read
- `mise run test --int --changed` runs act when only its time-limit helper changed, and `mise run clean` removes the repo's own caches (`.cache/act`, with `--all` the action caches too) and no longer names a folder nothing writes
- the changelog check refuses a date the calendar doesn't have (`2026-02-31`) and a version SemVer doesn't allow (`01.0.0`, `1.0.0-rc..1`), and no longer reads a `##` line inside a code block as a release
- `mise run serve` stops the other servers when one of them ends, and kills a server that ignores being asked to stop; `mise run setup` keeps its once-only mark in a folder of its own, not under a name anyone could guess in a shared temp folder
- `mise run lint` fails when `git` can't list the files for the client gallery check, instead of passing it, and `mise run scan` copies a changed file whose name starts with a dash
- the next version is counted from the newest version tag: a tag such as `vnext` is not a release
- the client Worker deploys only to an environment the site's Worker deploys to, pull requests into a release branch get the security scans, and the pull request check fetches only the scripts it runs
- the act proxy keeps a written port 80, refuses an address that is no host and port, and lets go of the far side when a request is dropped; a workspace package named like an SPDX operator no longer confuses the license check, the coverage check refuses a number that is none, and a helper script at the repo's root is linted and formatted with the others
- a refused license names the project that brought it in (`web:scan:`), and `--lock`'s help says which lockfile each project writes
- GitHub no longer counts the hand-written secrets list as generated, and does count the generated token files and content guide as generated and the map outlines as vendored; the dev container forwards the site's and the Worker's ports; a note or data file under a tasks folder keeps two-space indents in an editor
- Recipe Import marks an ingredient only where a step names it as a word of its own (not "oil" in "boil" or "salt" in "unsalted"), the longest name first, and keeps a step that says how much it makes; a cup counts as unweighed wherever the ingredient is used, a weight is found whatever the case of its name, and a recipe's own weights read past a blank line, a comment and a quoted name
- opening an album no longer writes its ticked list: the first list is made in memory and saved with the first tick, a list that can't be read is set aside under another name (and the page told once) instead of being replaced, and a picture ticked by its file is no longer unticked by a site picture of the same name whose pixels are another's
- a client gallery send: a `gallery.yaml` that can't be read, a cover that isn't among the photos, or one in the folder that isn't ticked is refused with words that say what to change; a cover or photo named in another case matches; the page's `rest: hidden` is kept; a download that would come out too big for the host is not offered, and one that did come out too big isn't made again until the photos change; old downloads are deleted only once the new gallery is written; the photos sent are noted as ticked; a photo in a folder with a dot in its name keeps its number
- removing photos from a client gallery goes to the gallery the Dev switch names, can be stopped, refuses when another removal has since taken the rest, and takes its History line back when nothing was removed
- an album send: a record write that fails partway no longer loses the note of how far a stopped run got; a pick made by fingerprint takes its number from a run that stopped and from the run after it; a file exported again while the preview is made stops the send; a PDF whose cover can't be drawn leaves nothing on the host; a run that only fills the album's camera and lenses is in the run log; two files of one name in two folders keep their own missing facts, named with their folder; a dropped edit takes its rights, release and tags off its own file's entry only; a person with no release is checked on a file the run leaves as it is
- a picture with a damaged color profile sends (its profile just has no name), and one with a grey profile is no longer treated as wide color; a film whose container states no length gets its poster and a record that passes its check; an exposure value that rounds to zero is left out of the record, and a country code that isn't two letters is left out of it too (typed in a cloud edit, it is refused with words that say so)
- a second export of one name beside the first (`a.png` beside `a.jpg`) is listed among the files that stay, with the file that goes up
- removing files from an album writes the record before the page, so a removal that is refused (Dev is on) leaves the page's cover and facts as they were
- a download of a large film from the host gets the time its size needs instead of ten minutes for the whole request; the local media folder is listed from the prefix's own folder, and a file deleted while it is listed no longer stops the list
- a client gallery's cover that isn't among its photos is said in the gallery's words ("The cover: the gallery has no photo …") instead of naming `media.yaml`
- infra's unit test set-up stops at the first step that fails instead of testing half the files, removes its temp folder itself, and its plan check no longer fails on a change because the shell asked for a drift check
- the workflow scripts in `.github/scripts/` are type-checked by `mise run lint`: every one is in the root type check with JavaScript checking on, and the gaps it found are typed (a release command given no version or commit says what it needs)
- browser globals are allowed in the site's source and tests and the Site manager's browser-side tests, and no longer in the site's Node task helpers
- `.config/coverage.toml` holds a bar for each project, and says what is and isn't measured; a project with tests and no bar of its own fails to start instead of taking another's
- the branch bar of the repo's own scripts, the shared packages, the client Worker and infra is what their tests measure today, rounded down (96 to 100 by project, where every project had 95); their only coverage skip marks are the lines that run a file as a command
- the website's bar is what its tests measure today, rounded down (99 for lines and statements, 100 for functions, 96 for branches, where it asked for 100 and 95 and no longer met them); its skip marks left are lines that can't run under test, each with its reason
- the Site manager's bar is what its tests measure today, rounded down (99 for lines, statements and functions, 95 for branches); its skip marks left are on what only a Mac, a real terminal, the real bucket or a real browser runs
- `pr.yml` and `pr-hygiene.yml` no longer start on a merge queue, which the repository does not use; turning a queue on means adding `merge_group` back to both
- `mise run format` with paths or `--changed` starts a generator (tokens, README blocks, README tables, dev container) only when a file it reads or writes is among them, so the commit hook no longer loads the site's content for an unrelated file; a whole run still starts all four
- `mise run format` no longer rewrites the two token files when nothing in them changed, and the README and dev container generators share one write-or-check (a file that is current is left alone and no longer printed)
- TypeScript checks the repo's own scripts, the browser tests, the Worker's tests and the Site manager's tests against ES2025, in step with Node 26, where four configs held ES2023 or ES2024
- the content guide's words are written in the guide itself (`apps/web/src/content/README.md`), and `mise run format` writes only its tables, between markers, where the whole guide was built from text held in a script
- the 0.5.0 section of this file was edited once: repeated lines are said once (Changes, Needs you, Settings, a cover that hasn't gone up yet), what breaks and how to move from 0.4.0 lead its Changed list, and three statements now match what shipped (the third picture stage is Check, and a picture never needs a town or a place to go up)
- a HEIC photo goes to a client gallery the way it goes to an album: converted on the Mac for its sizes and downloads, with the HEIC kept as its original; off a Mac it stays, and the preview says why
- a photo named as a HEIC that isn't one inside, such as a JPEG renamed to .heic, stays out of a client gallery with a reason in the preview; on a Mac it stopped the whole send with exiftool's error
- a request that has already gone no longer leaves its job or its album read running, a request that ends late no longer stops a newer read of the same album, one listener that breaks keeps the news from no one else, and the news stream always gives its place back
- held picture edits are checked when they are kept (an edit a sync couldn't read is refused), and one that is already bad in the file is passed over instead of stopping the album from opening
- a page renamed or deleted in the panel takes what this machine keeps for it along. A rename moves its folders, its waiting edits, its history and its run log to the new address; a delete drops its folders, its held and waiting edits, its sync journal, run log and ticked list, so a new page at the same address starts clean
- an album named with a slash at either end is the same album on every route, and a name that is no page is refused instead of read as an empty album
- an album whose site copy could not be read says why instead of failing the whole album read
- the online setting is not saved while the old folder settings in `.env` still wait to move
- a staged picture or film is shown only to the Site manager's own page (not to another site open on this machine), a staged film answers the part a player asks for so it plays and seeks, and an answer that sends the browser on to the media host carries the same headers as one that serves
- Activity no longer writes a third save of one page over another page's line
- a test that switches Dev on no longer leaves it on for the tests after it
- a named place cleared in a cloud edit leaves the web copies too, as do usage terms taken away: the restamp clears every tag the writer may set, from one shared list that the client clean-up reads as well
- an empty recipe file is refused as the note beside it says, taking one item out of a list is checked against the list, a page whose `page.yaml` can't be read no longer fails Changes, and a `gallery.yaml` that is a list or a word is said on the read and refused on the write
- a gallery shown as its client sees it reads each file from disk, not into memory: a file is saved once and kept a short while, so a long film's size, parts and tag cost no memory, the page's many requests share one read of the gallery, an original downloads with its own type, and a word that is no gallery's id is refused before anything is read
- one picture record that can't be read no longer stops Sync, a gallery draft or an album delete for every other album: only its own album's sync stops, naming the file and what is wrong, and it can still be deleted
- a new album or gallery and an album delete look again at what is on the site when they run, so one made in another window since the preview is not written over; a write is filed under the nearest folder by where each folder really is, a short link to a deep folder included
- place names looked up in the last second before the Site manager stops are written as it stops, with the credits they cost; a search for nothing asks nothing, a search with another limit is its own question, only the newest searches are kept, and a lookup that waits its turn is handed the place of the one that ends
- a folder link that points back up no longer reads for ever, and a link to nothing inside a folder is passed by; a formatter that can't be started fails at once whatever stopped it
- a tag the site's lists have in another case is no second entry when it is accepted, and is written to a record as the lists spell it; filling a record pins a picture with a named place and no town, as a sync does
- a second launch knows a running Site manager by a header on its answers, not by their wording; a history entry's id names its process, so two launches writing in the same millisecond never share one
- Repair site data uses the app's own places (saved and online names included) for a pin, and draws a missing preview once, when it is written, not at the look as well; a look at a client link that lasts some days says when it would end
- a new album is filed under Asia and Oceania (a new region in `site.yaml`) when its pictures were taken there, every other country of Africa and the Middle East is listed, and an album whose pictures name no country a region lists asks for its region instead of going under Americas
- ExifTool answers end on a mark no file's own text can guess, a value that starts with `#` or has a space at an end arrives as given, and `-@file` and `-common_args` are refused; a blank tag name is no tag; the local stand-in for the links store lists every key when no prefix is given
- turning place lookups on or off answers with the new state at once; a folder named like a film is refused instead of failing mid-play; a fault of the Site manager's own (a 500) is printed in the terminal with its request; a missing repository folder is said as that, not as git or gh not being installed
- the gallery preview's page rewriter takes an element out once (a second removal no longer takes its neighbor), ends the answer with a handler's error instead of hanging, and passes on no stale length; an album whose page is written already gets its record without a folder; a record's first write needs no journal folder; an item with no page of its own is refused a rename in words; a client link lasts at most 36,500 days
- Publish reads the deploy's "Live content" note by the same pattern as the clean-up and the deploy itself: a whole commit id, never a cut one
- a one-line list in a page file that is given an item with words of its own (a thing in a Toolkit group with its why) is written a line an item, instead of a record inside a one-line list
- the toolbar put into a page the site could not draw: the page's length is the final text's whatever was set before, headers given as lists are read, the caller's headers are left as given, a compressed page passes untouched, a redirect gives no head, and a page that is not there (404) gets the toolbar without the problem mark
- Update this copy: a merge that changed no file no longer lists the whole repository, a file that became a folder comes in, a file whose mode changed counts as changed, and a long list of files is asked in parts and staged from git's input
- place lookups: a point the service names nothing at (in a city it may list only buildings) takes the offline town near it, names are kept on a 1 km grid instead of 5 km so a landmark no longer names pictures several km away, and a far city is no longer the pin for a village that is not listed
- times and tracks: a typed time must be one the calendar has and a zone after it a real zone; a shift that rounds up reads `+1m` or `+1h`, not `+60s` or `+59m60s`; a GPX file may quote with either mark and a point whose numbers are not numbers is left out; a track or neighbors across the date line are followed the short way round; a Timeline segment timed in UTC keeps its zone, and a missing point or offset is no longer read as zero; a country inside another (Lesotho) is named by its own outline
- Fill in fits each camera's clock against the location track by itself, so a camera whose clock is hours off no longer moves the right times of another, and is still set right when the other has as many pictures; with a Timeline, the unused lookup of the track's middle is skipped
- the gallery preview forgets what it read after a Send or a sync, so a link already open shows the gallery as sent; a file it let go leaves the disk a while later, so an answer made a moment before still reads; and saving held edits passes over an entry a sync could not read (counted in the answer) instead of refusing the whole list
- the album list's "needs attention" numbers are kept beside the local settings, so they show after a restart, and albums not opened yet are counted in the background, one at a time, after the list is first asked for
- an experiment takes pictures in the Site manager: its page lists among the site's items, its record can be made once its page is written, and a sync sends its pictures and films
- a client gallery's thumbnail is asked for by a photo id alone: a name with a folder in it is refused before the bucket is read
- start-up no longer waits five seconds on a taken port when it found nothing to stop
- held edits, ticked lists, the place caches and the needs-attention counts are flushed to the disk before they take the old file's place, so a power cut leaves the old file whole
- a Sync job is named by its album's title, as loading it is, not by its folder name
- accepting some of the suggested face tags checks only the accepted pictures' files for changes; one left unticked that changed since no longer refuses the write
- an edit of what the site says of a picture holds its album the way a Sync does, so the two never write one album at once; its new tags join the site's lists only once its checks have passed, and a run refused after its copies began to change is not run again
- History has a line for a page renamed, a row copied, a recipe or guide edited, and a change to the site settings or its labels, which left none before
- a client gallery's Sync and its draft read and check only the gallery's own storage, so they no longer need the public host's keys; a folder named beside a gallery's folder is no longer taken for one above it
- a download saved to disk makes the folder it goes to, and one cut off part way leaves no part of a file behind; a header named twice in different case is signed once
- undoing one line of a page's pictures refuses a folder that is a link to one outside the content folder, as undoing a field does, and a path with a backslash
- a mark left to confirm in a recipe's or guide's Cooklang file, such as the steps New leaves to confirm, is listed among the page's held marks
- a label rename that fails part way puts back each file by itself, so one that can't be put back no longer leaves the rest as written, and site.yaml is put back only when its own write went through

## [0.5.0] - 2026-12-25

### Added

- the Site manager (`manage`), a local app in place of the `media` command. It began as a media app in a window of its own (#119, #122 to #127), and its work, from Who, What and Scene tags, places and times with a preview and undo, to sending albums and galleries, client links, storage checks, gear and faces, is now in the panel below
- client galleries built from Lightroom Who, What and Scene keywords (#120)
- markurtz.com sends no mail and says so (null SPF, DMARC reject)
- `content:` pull requests, for changes to content alone: they run CI at smoke, report whether they go live on merge, never bump the version, and each release's notes list them under Content; `CONTENT_DEPLOYS=off` pauses content
- HDR photos: Lightroom's gain-map JPEG exports get HDR copies, shown in HDR on HDR screens in the photo viewer and on a photo's own page (with the screen's full headroom, in either theme), in album and client gallery grids and at the top of posts and Lab projects (kept near the page's white), and in client galleries' viewer; cards, rows, lists and link previews stay SDR.
- export formats for each use: site copies in sRGB or Display P3 (wider profiles become Display P3), sRGB link previews, and a 16-bit TIFF beside an export as its print file. Client gallery photos download as Share, Screen or Print, one at a time or as a selection, and a whole gallery as its Share or Screen zip; an HDR photo's Share and Screen JPEGs keep its gain map
- personal-use terms for client photos, on a page beside the client portal that each gallery links to; every file a client gets carries the terms and its copyright mark
- the footer's license line names what each page holds: code and writing everywhere, and photos, films or YouTube thumbnails only where a page shows them
- schools list what was made there, and a closed project with no link shows Not public
- one page format for albums, projects, recipes, hosted posts and client galleries: a page's top, covers and body rows (text, notes, places and runs of photos) in its `page.yaml`, or a client gallery's `gallery.yaml`, laid out by time or as written, with a toolbar to search, filter and sort. The Site manager's panel lays it out
- Lab projects can carry a build guide (`guide.cook`): its materials, tools and steps, with a photo for each step
- a recipe's page switches between the recipe and its photos
- a photo's or film's About panel: its caption, tags, place, gear and how it was taken, from its own page or the photo viewer
- `draft: true` in a page document keeps its album, project, recipe or hosted post off the site; a recipe that uses a draft recipe names it without a link
- the Site manager edits the site in place: `manage` starts the site's own dev server with a Site manager panel on Astro's dev toolbar (⌥E), about the page shown, that lists what can change on it, steps into each part, outlines it on the site, and writes a page's title and summary into its `page.yaml` as they are typed, laid out by the repo's own YAML formatter so a save changes only the lines it edits, the page redrawn in place at each pause; it has Search (⌘K while open), docks beside the site at three widths (Panel, Wide and Full) with the site narrowed beside it, and follows the site's light or dark theme
- pictures staged on this machine show on the dev site at once, through the Site manager's own media address
- the Site manager lays a page out as the site draws it: its top, then each section as a card holding its rows, with a menu to edit it or move it up or down, then the page's pictures. "Add a row" offers only the rows the page takes, a row comes out after one more click, and each section, text, note and cards row has its own screen: a section's title (and its dates and places on an album), words with a small Markdown toolbar, the marks held to confirm, a tip or a width on an entry's page
- Home's cards in the Site manager: hand-picked cards reorder, come off and are added from a picker that searches by title and marks drafts and addresses no page has, with the words on a door's card and the "see all" link; a run of every entry of a kind can say how many, or be picked by hand from what it shows
- a list page in the Site manager shows its entries in the site's order (pinned first, then by date, priority and title), so no entry keeps an order of its own, and a Table edits titles, dates, labels, pins and drafts across many entries
- software, research, projects, experience and talks take a full day as their `date` (a month or a year stays allowed until the day is known), so entries that share a year order by the day, and a new entry starts on today's date
- the Site manager's foot has Changes and Publish. Changes says what differs from the live site in plain words, by page, then Pictures, Page and Photo files, with the site settings apart: pictures added or taken off, words, places, times or tags set on so many pictures, a fact's old and new value, never a file name, with the checks that fail and the held marks; every line has its own Undo, in view and kept in reach by keyboard, and one count everywhere includes the picture edits waiting for the originals. Publish uploads the staged pictures, sends the changed content files as a `content:` pull request that merges itself once its checks pass, and follows it until it is live. It never touches code, `main` or the checked-out branch
- Publish takes a page at a time: Changes ticks every page by default, and a page goes with what it needs (the settings it uses, a page it names, both halves of a page moved, the pages that stop naming one taken away), said beside its tick; the foot's Publish says what it sends, and a draft with facts still to confirm stays here with Fill in first. Content pull requests leave the AI boxes unticked, to fill in on the pull request
- History has Take back on a live Publish: it opens a pull request that puts its pages back as they were, for you to merge
- Activity says each sync, Send, new page, client link and take back in words, never as the command that ran
- New asks only a title and a date, cut to what the kind takes; every other fact a kind needs is written held, as To fill in or as a guess to keep, on the draft's own screen, which opens once it is made. A new album starts from its folder: its dates, cameras and place come from the files, and its Pictures open to choose from
- Site manager checks run after each write: a failing row is marked, Changes counts it, and Publish waits until none fail. A file changed on `main` and here as well also holds Publish
- after a Publish merges, "Bring this copy up to date" moves the checkout to `main` in one step. It only does so when every file `main` changed matches here or is untouched; otherwise it changes nothing and says which files differ
- client galleries in the Site manager's panel, on the Clients page: New gallery, and for each one Show on the site (the real client portal inside the dev site, reading only, with a link that works for that launch alone), Photos and Send, Details written into `gallery.yaml`, Links (new, copy, revoke) and Delete, which asks for the gallery's address typed out
- Places and times in the panel: one place picker from any place cell, a picture's screen, a day's row or the bulk bar (places as you type, the album's places, a mini map with a pin to drag, a pasted point or a name of your own); a place is a name with a point and a town is never needed; a picture's own GPS stays unless Replace is ticked. Time and place: each camera a column with its clock in words and a fix to Apply, a day's menu to shift one camera, clocks far off flagged, and a working map. A picture's time edits as date, time and zone with nudges. Each change is held for Save edits; Settings lists the location history files
- place names from the GeoNames web service, with a free account name set in Settings, Place names: only typed words or a rounded point are sent, only the spots pictures use are kept, and offline a town within 25 km or the country a point is in names it
- a phone or action camera video names its camera from its own tags (a Pixel video joins its phone's photos), and one that kept only a UTC time is shown in the zone of that camera's nearest photo, from its start
- Save edits also writes pictures only the site has: a client gallery's at once, and a public album's into its record, with their stamped copies staged for Publish
- Settings in the panel, one page in three sections with an index. Pictures: Writes go to (Production or Dev), Storage (Verify uploads, Delete old copies and Repair site data, each looked at first, Production only), Faces (tag every picture a face is in, picked a picture at a time) and Tags (rename, merge or retire a tag across the attached folders and the site's records, and who has a model release). Site labels: each list of labels, named by its form field, with the pages that use each value, to add, rename, merge into another (every page and filter that uses it changes in one go) or take out once unused; an organization or a slug reads as its words. Recipes: the weights table for the metric switch, where a grams value that isn't a number above 0 says why
- the Site manager's menu has Needs you (blocked pictures by reason and guesses to check, page by page, with failing checks, held marks, drafts and empty albums, each opening where to fix it), History (a page's saves, publishes and commits) and Activity
- `MEDIA_CHECK=1` makes any site build look for every file the media records name on the media host, as the deploy build always does; CI's build sets it, so a pull request that names a file not yet uploaded fails
- a page's pictures in the Site manager panel, in three stages: Choose (tick what goes on the site), Fill in and Check. List, Grid and Time and place share one bar to group, sort, filter and search, and a selection brings a bar to set words, tags, a place or a time shift for all of them. One picture opens as a screen of its own, in place under its row or in a drawer, by the panel's width, and says where the site uses it. Web copies are made in the background as pictures are ticked and edited, so the dev site shows the page as it will be; edits to the photo files wait for Publish, which writes them into the originals first, and Discard takes them off the dev site again. A picture with a point but no town shows its degrees
- only the pictures ticked for a page or client gallery go up: the Site manager keeps each one's ticked list on this machine, beside its held edits, and a new file waits unticked. A page already on the site starts with its pictures there ticked, and the rest unticked: ticks made by hand under the old settings (`take:`) aren't carried over. Two pictures of one file name in two folders are two pictures, each ticked by itself. A picture on the site comes off only once it is unticked, listed as leaving at the next send, and Undo of that change in Changes ticks it again; a ticked file renamed or moved stays ticked by its pixels, and two tabs ticking at once can't undo each other's ticks. Every file in an attached folder is listed, and the list says how many files it doesn't show
- more picture work in the Site manager panel: Add pictures shows each folder's folders inside with their counts; a film plays in its details; edits made on the site while a picture's folder was away wait for Save edits once it is back; the old folder settings from `.env` can move without the folders not plugged in; a long job shows at the foot with how far it has got and Stop; and a page's History lists its pictures' edits, each with Undo, which shows what goes back first
- a Sync or Send names any words on the site that a file's own words would replace or take off, and the web copies made in the background leave those files for Send, so nothing typed on the site goes quietly
- a cover, a section's hand pick or a block's place can name a picture that is ticked but hasn't gone up yet, by its fingerprint: it is marked "Not on the site yet", the build and the checks pass over it until it has, and the send that puts the picture up writes its number in its place
- the Site manager reads a page's pictures as its held edits make them: each says whether it is on the site, going up, blocked (with what it needs: a time, a zone or words), or off, and why; whether it is too small for the site's smallest copy; and the page counts each
- the Site manager's Facts row: a form for a page's own facts, drawn from the site's rules for its kind (text, dates, numbers, switches, label menus in the label's words, page pickers by title, links, titles with their own dates, tables), written into `page.yaml` as typed and held with the site's own reason when a value would be refused; entries with no page of their own (a role, a paper, a talk) get the same form; a field that names something offers only what the site takes: gear is picked from Toolkit's names, a role's work from software, paper, talk and project pages, and a plans file only by a number the page shows
- the Site manager edits a recipe's or a build guide's Cooklang in the panel, highlighted, the page following each pause, and turns a pasted recipe into Cooklang to tidy
- the Site manager edits Toolkit's gear rows: each kind of gear, its summary, its groups of things in use with why each is worth it, and what's no longer used
- a talk's YouTube video is checked as an 11-character video id
- the Site manager makes, copies, renames and deletes pages: + New on a list page or from Search asks a kind's facts and starts a draft; Duplicate copies a page or a row; Rename and Delete show every page that changes before anything is written, and move or take off every card, list item, link and recipe that names the page; Used by lists them, and Draft switches a page on and off the site
- the Site manager's Summary field says where each kind of page's summary shows on the site, and isn't offered on roles, papers, talks or recipes, whose summary the site shows nowhere
- every kind of page can be a draft: the dev site shows it, and a build leaves out its page, the cards and list items that name it, and any recipe that uses it names it as a plain ingredient
- experiments are a kind of page of their own, under Lab, with a list page and a page for each
- sections over a page's pictures: a section's `items` pick pictures by hand on top of its rule, its `look` lays its pictures out as a grid, a row, wide or with a route map of its places, and `rest: hidden` leaves Everything else, the pictures no section took, off the page
- the Site manager shows an album's or client gallery's sections as cards with their rules as chips and a strip of the pictures each takes, ending with Everything else; a section's screen sets its title, layout, rules, words and hand picks, and Top's Layout and cover picks how the page opens and its covers
- a client gallery's screen in the Site manager is laid out as its page: its details and Layout and cover in Top, its Links, then its sections. While a gallery is open, the foot's Publish is its Send, and the last stage of its photos is Send
- a section's screen lists its pictures in the picture workspace's List view, sorted by time
- the Site manager's menu has Client galleries, from any page: it goes to the client page with the panel on the galleries' list, where New gallery is; and on that page, in the Site manager only, a note with a button says galleries are made and sent in the panel
- each client link says what its client may do, set when it is made: download originals, share single photos, make collections to share; and the day it was last opened. Links sent before keep everything they allowed. A gallery shows on the site as one link's client sees it
- the Site manager's Tags files a plain Lightroom keyword under Who, What or Scene in every picture that has it

### Changed

- **Breaking:** a client gallery's `gallery.yaml` lays out its page in the short form every `page.yaml` uses (`flow`, `top`, `covers` and `body` rows), edited on the gallery's Page screen with the page's own rows. One in the old form, or with layout edits still waiting from the Page view, is shown as converting leaves it and changes only when Convert is pressed, which keeps `gallery.old.yaml` and `pages.old.json` beside them and keeps the new file only if it lays out the very same page. A Send refuses while old edits wait; galleries already sent stay as they are for their clients
- **Breaking:** every album, project, recipe and hosted post is a folder of its own, holding its `page.yaml` (its facts and how its page is laid out) and its media record as `media.yaml`; recipes keep their steps in `recipe.cook`. Records left `src/content/media/`, a page's covers moved from its record to its `page.yaml`, dates are `date` and `until`, and the page checks stop the build when a page names a picture, tag, place or camera its record doesn't have
- **Breaking:** hosted posts are no longer MDX: a post's words are the `text` and `section` rows of its `page.yaml`
- **Breaking:** every page is a folder holding its `page.yaml`, and the folder is its address: software, papers, talks, jobs and schools, posts published elsewhere, Home, the list pages and the plain pages all moved there from `software/`, `research/`, `talks/`, `roles/`, `education/`, `posts/` and `pages/en/`. `toolkit.yaml` and `accessibility.yaml` are Toolkit's and Accessibility's `page.yaml`, and `labels.yaml` is `site.yaml`'s `labels`, beside each list page's `filters` and the recipe `weights`
- **Breaking:** `page.yaml` is written in a short form: the shared keys, then `top`, `covers`, the kind's own keys under `facts`, and `body`, one ordered list of rows (`section`, `text`, `note`, `media`, `place`, `cards`, `gear`, `cook`) that need no ids. Home and the list pages show other pages through `cards` rows, by hand or every entry of a kind, and Toolkit its gear through `gear` rows. Software is `title`, `summary`, `date` and `priority`, with `repo: owner/name`, or `owner` for one with no repository
- **Breaking:** `packages/page-format` is `packages/content` (`@markurtz/content`), and holds the kind registry, the short form and `site.yaml`'s schema besides the page format
- **Breaking:** the `media` command is gone; the Site manager does its work. It lives in `tools/manage` as `@markurtz/manage`, starts with `manage`, and its block and commit scope are `manage` (#122)
- **Breaking:** the site's own pictures are Home's media: `photos.yaml` and `src/assets/photos` are gone, and Home's first cover is the portrait Home and About show (none until one is set). Content is `apps/web/src/content` alone
- **Breaking:** the Site manager opens on the site rather than its own page: its address is `/_manage/start`, and `--hot` is gone (the dev server redraws as files change)
- **Breaking:** a folder's settings moved from `.media.yaml` to the app's own settings, and "Local only" folders are gone: the app writes any old ones to `.local/moved.txt` and shows them in the album overview
- **Breaking:** the `media` command's earlier change history is not carried over, and the folder-wide fixes of tags, words and formats are gone
- **Moving from 0.4.0:** the content in this repo is already moved to one folder per page, each with its `page.yaml` in the short form and its `media.yaml`, with labels and weights in `site.yaml`; content written by hand for 0.4.0 needs the same layout (the content guide shows it). A client gallery's `gallery.yaml` with only `title`, `place`, `date` and `cover` reads as before; one laid out with `intro`, `sections` and `blocks` opens as converting on the Clients page until Convert rewrites it, keeping the old file beside it. On its first start, `manage` moves each folder's `.media.yaml` and the `MEDIA_LIBRARY` and `MEDIA_TIMELINE` lines of `.env` into its own settings; move the ignored `tools/media/.local` and `tools/media/.clients` folders to `tools/manage/` by hand
- an edit never touches a RAW file: its words, place, time and tags go into the XMP sidecar beside it, made when it has none, and an undo takes them out of it again. Settings › RAW files has a switch, off at first, to write the RAW too (`writeRaw: true` in the Site manager's settings file). A sidecar's GPS place is read back
- the Site manager no longer has routes for the old media window that nothing used: changes, cloud arrange and stamp, location history stays, album rename and switch, and the catalog list and history
- the GitHub profile README is two lines: who I am, the projects I created (the pinned software, in its order) and what I'm working on now, then markurtz.com. Its writing, talks and links lists are gone
- Home, the list pages and the plain pages are drawn from their `page.yaml` rows in order: Home's sections and cards can be added, removed and reordered, a list can be narrowed with `where` and cut with `limit`, a section's link comes from its title, and a row a page can't show stops the build
- what each kind of page's body takes is one set of rules in `@markurtz/content`: the site refuses a page that breaks them, and the Site manager offers only what fits
- the content guide (`apps/web/src/content/README.md`) is written from the kind registry: each kind's folder, the page document, the body rows, each kind's facts and the settings
- Sync stages a site page's pictures on this machine instead of uploading them; Publish uploads them. Client galleries still go straight to the client bucket. A page's layout, a client gallery's too, is written at once
- markurtz.com runs the newest release's code, from that release's own config, with the content on main: a merge that changes content alone goes live by itself, with no release, and code waits for a release. Content that the released code can't build, or that still has a held fact, waits with one "Content waiting on a release" issue
- the old /dev/ build is gone; dev.markurtz.com is the preview
- client photos are private and revalidated (no-cache with an ETag); originals, zips and share previews are never stored
- the client API limits each link to 100 new shares a day on top of 30 an hour, and says when to try again
- every CI job runs behind the firewall without sudo, except the ones that install browsers
- a Sync of a big album goes at an even pace: each file is kept in a journal on this machine as it goes, and `media.yaml` is written every 200 files or 30 seconds and at the end, so a first sync of 3,000 pictures takes about a minute, not half an hour, and the Site manager keeps answering while it runs. A Sync that stops leaves its journal, and the next one sends only what is left
- a page's `media.yaml` keeps only its last 10 runs, in counts and notes; each sync's full run, with every file's outcome, is kept on this machine in `tools/manage/.local/history/runs/`. Older records, whose runs list every file, still read
- opening a big album, and its Sync preview, read each picture's HDR and color space from the folder's cache instead of from its pixels each time, and a parsed `media.yaml` is kept until its file changes: an album of 3,000 opens again in about a second

### Fixed

- checking an album leaves other albums' files alone: of a folder outside its own (one that holds a picture's RAW), only that picture's files are checked
- a file the Site manager can't draw (empty, text named .jpg, a RAW with no picture in it) shows a stand-in thumbnail that says "This file can't be read", not a broken image
- on a Mac, an edit writes into the file in place, so it keeps its creation date and its Finder tags; and a file whose own write fails leaves its sidecar as it was
- opening an album in the Site manager reads its folders once, however many parts of the panel ask for its pictures: the pictures, the section cards and the section checks each started a read of their own, three bars for one album. A read the panel no longer waits on stops. Its bar counts only the files that still have to be read: a library read before answers from its cache, so the bar is the album's own files
- a file added to, changed in or taken from a library folder shows on the Site manager's Pictures without a reload, about a second after the folder goes quiet: the page now listens for the folder news the tool already sent
- a file dropped on a page's place in the Site manager is written to disk as it arrives instead of held whole in memory, so a film of gigabytes can be staged
- the host check and clean-up never take away a file written to the media host in the last 30 days, which another clone's unpublished work may name
- the Site manager's media address for the dev site serves staged pictures only to a browser holding this launch's key, as the rest of the Site manager does
- a client gallery's `gallery.json`, runs and link list are written only over the version read (R2 by its ETag), so a Sync, a new link and an edit in the cloud at the same time lose nothing: a link or run tries again, and a Sync or edit whose page changed since its preview says to look again
- client galleries: Play on the Map tab plays the film instead of stopping, a message shown while the photo viewer is open comes back to the page when it closes, and a second press of "Download all" while its files start is ignored
- a client gallery shown on the dev site runs its share pages, subset shares and share Delete as the client portal does
- Save edits keeps what didn't write, lists each file that failed and why, and lists the facts the photo files disagree on, instead of dropping them as written
- clearing a page's last cover takes `covers` out of its `page.yaml` instead of writing an empty list
- the Places map draws country outlines when they arrive before its style has loaded
- a fact set to nothing in Save edits clears it from the photo files
- a client gallery's pictures ask for no alt text, as a gallery shows none
- a Sync that takes photos off a gallery also takes them off its cover, parts, deliveries, page and places, and stops with the reason when its page can't be read
- Enter while an input method is composing no longer adds a tag
- a gallery's page says when its photos can't be read to check its sections, instead of showing nothing
- repo-wide review fixes before 0.5.0: client API caching, film ranges and limits; Cloudflare zone security settings in code; contrast of the design tokens; workflow scripts linted; setup runs pnpm once; stopping `mise run serve` stops every server
- saving a folder's settings refuses when its file changed since the preview (#128)
- a project's downloads from the media host save as files instead of opening in the tab
- Professional: job lines for every role, five projects that aren't public, Tango in C#, the WashU reports under WashU, four talks that weren't mine removed, the Edge AI panel credit, and the LinkedIn and GitHub buttons open in the same tab
- client gallery downloads, originals, print files and films go out without GPS, camera serials or a TIFF's text fields; place stays at town level, and photos sent before are sent again clean. Content checks refuse a GPS position or serial number in any content file
- the Site manager writes each file through a temporary file of its own, flushed to disk, so a crash or two writes at once never leave half a file
- the Site manager formats long YAML files, such as a large album's record, instead of failing past 1 MB
- the Site manager answers a request it can't read with a plain refusal instead of a server error
- the Site manager judges a picture as blocked by its edits waiting as well as its file, and says why in a few words that stay inside its own tile or row ("Needs a time +1", "Needs an export +2"), with every reason on the hover and on the picture's own screen; a best guess reads "Guess"
- the Site manager judges a picture as blocked by its edits waiting as well as its file, and says why in a few words that stay inside its own tile or row ("Needs a place +1", "Needs an export +2"), with every reason on the hover and on the picture's own screen; a best guess reads "Guess"
- the place picker reads a point pasted back as the tool shows it (`54.79°S 68.29°W`), its small map lets go of a pin whose drag ends off the map, and its country outlines draw whether they or the map's style load first
- Time and place asks for its hours' place names four at a time and shows each as it arrives (a long trip asked for hundreds at once and showed none until all answered), reads the location history for the right hour in half-hour time zones, keeps a camera column when a filter takes the shown camera away, says when Apply had no time to shift, and keeps a clock fix set aside with Not now set aside, saying so
- Words for several pictures says how many of them have words already before it replaces them, and Choose's list sorted by rating says each picture's date beside its time
- in the picture views, a narrow row's thumbnail closes the picture it opened, the cover wears its star in Choose's list as in its grid, Check uses its whole width when nothing is blocked, a search finds a tag by any level of its path, two attached folders with one name are told apart in the folder filter, and a picture with no gear has no empty Gear heading
- a tick made while other windows keep changing the same album's ticks is tried again as an edit is, a small editor stays above the panel's foot and closes when Tab leaves it, and the select-all mark shows its part-ticked state in forced colors
- the tag picker looks in the root typed in front (`who: Ana` from the What column finds Ana), never offers a tag already on the picture as new whatever its case, and starts at the top row when the root is switched
- words changed and then changed back while another window edits the same album keep the last change last, another album's pictures never show while an album loads, and storage that can't be written no longer stops the picture list
- pictures grouped by section put a section the page doesn't name after the ones it does, a long album groups without copying its lists, an off-screen stretch of a view takes its new height when the view or filter changes, and a thumbnail that failed is tried again when its file comes back
- a client gallery's Send says only what a gallery can do, in Send's own words (it spoke of Stage and drafts), and warns when leaving a photo out costs the gallery its "Download all"
- one picture shows whole in its own shape (a portrait was cut to a 3:2 frame), a film carries no card crop lines, Previous and Next switch off at the first and last picture, and an empty caption no longer opens an empty Separate caption box
- a tag's or a time's small editor follows its row when the panel scrolls, and the focus goes to the cell's add button when a tag's chip is removed or renamed, not out of the panel
- a picture filter that no picture has any more (a tag since removed, a folder since detached) still shows in its menu so it can be put back to any, and the "None match" words carry a Clear filters button
- every control in the Site manager's panel is at least 24 px to press, its hint icons, counts and placeholders read at 4.5:1 in both themes, and a hint's words draw over any row or panel edge. A window too narrow for the site beside the panel can set the panel aside to see the site, and a save's reload no longer shows the site full width for a moment
- a place or time set by hand reads "Set by you", one from the file "From GPS in the file", and Set place on a group keeps each picture's own GPS point, giving it only the town's names
- a Save edits stopped partway, by Stop, a fault or the app closing, is listed in History with an Undo for the files it wrote
- the picture edits waiting for Publish are kept on this machine, not in the tab, so a closed tab, a crash or a second window loses none of them, and two windows never write over each other's
- each camera's clock says how it stands (agrees, a number of hours behind or ahead, or nothing to compare), read against your GPS track too, and a zone guess must agree with the places the track passes
- a Sync reads the edits kept for Publish, and only one Sync of an album runs at a time
- Undo in Changes on a page the site never had no longer deletes it for good: Delete this new page asks first, and it, like any new file an Undo takes away, waits in the trash for Activity's Put back
- Save edits moves every capture time a photo keeps (taken, digitized and XMP) together, builds each edit of a picture on the ones before it, and reads the files back: a value that didn't land is listed as failed instead of shown as saved
- Import on a recipe keeps its facts block, and a recipe without facts the site can read is never written
- Set place refuses a point no place on Earth has, and 0, 0 (what a camera writes with no GPS fix) is no place, in Set place or in a file
- Detach on a folder asks first, naming the settings that go with it, and the folder can be attached again with them
- adding a weight Settings already lists says so and goes to its row, instead of writing over it
- Duplicate on an entry from its list makes the copy and opens it, instead of reloading the page; a new entry shown only as a card opens on its list, on its own screen
- a New that is refused puts the focus on the first problem, so the reason is never missed
- after Delete the panel opens on the list, not on the screen of the entry that went
- the foot says how many fields aren't saved while a form holds a value the site would refuse, instead of "Saved"
- one Lightroom keyword is one tag: the paths of its parents and its flat copy no longer join the site's labels as tags of their own, and the parents' paths stay in the file when tags are written
- a section card counts its pictures only when it has some, instead of "0 pictures" on every Home section
- Top reads Details, the page art (or Layout and cover), then Facts on every page
- a page with no cover chosen keeps the picture it opens with: a tick or a web copy of an earlier picture writes the first one as its cover instead of taking its place
- a camera whose clock shares no moment with the one with the most pictures is read against another that keeps a zone, so a GoPro behind by hours is found by the phone's pictures
- a picture reaching the site no longer writes Toolkit or replaces an album's typed camera and lenses: a Sync lists gear Toolkit lacks in its notes, fills only empty facts, and the Facts row shows what the pictures say beside a typed fact as a guess to accept
- an album's Facts pick dates from a calendar beside the box, set its priority (1, 2 or 3, its hover saying what each does) and add its tags by typing from the site's list; every entry's Card group sets its priority too, with only the numbers its kind takes
- a field's help is its info hover alone, never a sentence under it as well
- a Home row's By hand and By rule show what the other way would hold, and change the row only when its button is pressed, so a look never drops the picks; the count's hover says a row holds three
- a section's menu has Remove beside Edit and Move, Home's sections no longer offer album layouts or picture picks, and Add a row opens its form in sight
- a field the site refuses says why in the site's words, never the rule's raw message
- an album's Rename is off with the reason as its hint, the delete sheet names the files that go with it, and Escape in an open step closes that step only
- a tag a picture brings that the site's lists lack stays off its record and its web copies until the album's page has it added, so the site still builds; the page suggests it, and a camera or lens Toolkit lacks, with one press to add
- Everything else splits into one titled section a day or a place, a map is a row of its own, and Full opens a page as its outline beside its first row
- an entry's own page opens on the same entry screen as its row in the list (card preview, Card, Details, Page settings), then its body rows; at Full its rows sit beside it
- sections count every ticked picture by its facts as they will be (edits held on this machine included), mark one that still needs something with a red dot and a count, say how many an earlier section took, and a new section takes its pictures by a day, place or tag straight away

## [0.4.0] - 2026-12-17

### Added

- animated coming-soon drawings for albums, films and project pages (#114)
- photos' cameras and lenses connect to Toolkit, and sync adds new gear (#93)
- album tabs, a three-column photo grid and the viewer on any picture (#74)
- plain pages: Home picks, About and Toolkit chips, one text column, one message layout (#90)
- client galleries through media sync, with films, client links and host upkeep (#88)
- cook in a dock that holds one recipe or several across pages (#85)
- open every single-thing page with the details view and one Share menu (#84)
- recipe drawings by course and drawings for photos, experiments, explainers and notes (#87)
- media sync sends films, PDFs and downloads (#86)
- cards with no picture draw one of three for their kind (#82)
- one chip part, with role and gear chips that land where they point (#83)
- media sync sends pictures to their items (#81)
- one row card and one sized card, each clickable as a whole (#78)
- per-item media records and the media catalog group (#77)
- one list toolbar with sort, filters panel and chips (#76)
- software logos rest in ink and fade to their own colors (#75)
- one tab band for Professional, Lab, Studio and Blog, switching in place (#72)
- page tops and cards tell a small story, and the MIT lecture card gets its picture (#71)
- add the media command and its meta group (#70)

### Changed

- move the last five drawings onto their own motions (#115)
- remove dead code, styles and assets (#107)
- use current web platform features (#106)
- cut the art runtime's hidden web and eight unused drawings (#105)
- draw every small icon from one cached sprite (#104)

### Fixed

- Firefox nightly: cooking tests skip the region-name crash, and Toolkit keeps focus on its line (#118)
- GuideLLM's arrow takes its own blue (#117)
- dev review fixes for logos, card drawings, chips, roles, tabs and the colophon (#116)
- any client share can be stopped, HEAD reads no file, sizes and ranges are right (#97)
- e2e builds what it tests, scans and tooling fail loudly (#113)
- album grid photo sizes, tab links, dock room, re-edited client photos and film names (#112)
- clean-up keeps what the deployed release and open pull requests use (#111)
- gallery photos keep their own ids, re-edits drop old copies, and hints keep --dev (#110)
- temperature ranges with the scale on both ends convert as one range (#108)
- Safari header lists, film previews and maps after a tab, failed art loads, long timelines, list address (#101)
- media tools' clean-up fails closed, scratch files go, and gallery sync edge cases (#103)
- recipe Metric, scaled yields, swap reset and Cook's timers, sound, Esc and focus (#100)
- album gear facts follow every sync, and more camera and lens names find their Toolkit group (#102)
- embeds keep their style, and only embeds can be framed (#96)
- kept header and footer links follow a tab switch, and a Studio tag hides the albums (#98)
- plans need no state write, the egress proxy survives bad tunnels, icons take no color text (#99)
- private pages send no referrer, load no visit counter and log no addresses (#95)
- answer the albums review (#94)
- check the tag filter's region without the name query that crashes Firefox (#68)

## [0.3.0] - 2026-12-14

### Added

- add missing Neural Magic posts, talks and model releases (#66)
- my real recipes, linked to each other (#65)
- add site search and a photo tag filter on Studio (#57)
- approved 0.3.0 words for unfinished things, About, Blog, Privacy and Colophon (#59)
- "From my toolkit" cards that open Toolkit at the gear a page used (#58)
- Lab: projects, recipes with cooking aids and cook mode, and experiments (#51)
- bring the TensorFlow post over from Medium (#50)
- Explainers and Notes lists, first-ran notes and post placeholder art (#46)
- Studio's map, a page for each place, and album maps (#43)
- light card art in light mode, as the page tops draw it (#44)
- Software cards as rows with one-ink logo tiles, and project logos drawn on Home (#40)
- Studio: priority timeline, Your galleries, photos with their own addresses, client page under Studio (#39)
- page polish: two-group menu, Toolkit, project logos, Blog lists and quieter filters (#36)
- upload Lab, recipe and post photos, with camera details and places, and no locations (#30)

### Fixed

- accept pruned photo numbers in projects and recipes, and keep Toolkit's focus in Firefox (#64)
- drop aria-hidden from the blurred photo preview (#63)
- give a workflow's firewall start 2 minutes, then one more try (#49)
- check the client page where the deployed build puts it (#42)
- let a test's photo downloads finish before the test ends (#38)
- upload code scanning results only from jobs that pull requests run too (#35)
- give the media tool's photo sync tests time on a slow runner (#34)
- show how a photo was taken, and tighten the site checks (#32)

## [0.2.1] - 2026-12-13

### Changed

- give every project its own .mise and tests (#27)
- move the site to apps/web, each project building to its own dist/ (#24)

### Fixed

- close the issues the bots opened after #27 (#29)
- close the post-0.2.0 CI/CD gaps and remove the AI comment (#22)

## [0.2.0] - 2026-12-12

### Added

- put dev on dev.markurtz.com, and name Cloudflare as the site's host (#18)
- markurtz.com 0.2.0, private client galleries on Cloudflare (#13)

### Fixed

- pass secrets to the Workers deploy, and bind the client Worker's KV namespaces (#17)

## [0.1.0] - 2026-12-11

The first release of [markurtz.com](https://markurtz.com/): my professional work, writing, workshop projects and photography in one place, with the same facts kept on my GitHub profile.

### site

#### Added

- Home, About, Professional (Software, Research and Speaking), Workshop (Builds, Designs and Code, with a page per project), Studio (an album page and a page per photo or film), Blog, Toolkit, Colophon, Accessibility and Privacy pages, plus a 404 page and an expired-link page.
- Hand-drawn page art that plays once as each page opens, and on cards when you hover or focus them. With reduced motion it shows the finished drawing.
- Light and dark themes that follow your system, with a button to switch.
- Search and filters on every list page, kept in the address so a filtered view can be shared.
- A photo viewer with keyboard and swipe navigation, a share and credit menu on every photo and film, and an embed page for each one.
- Feeds for the blog (RSS, Atom and JSON Feed), a sitemap, `robots.txt`, `llms.txt`, `security.txt`, a web app manifest and a link preview image for every page.
- Page counts from Cloudflare Web Analytics, with no cookies and on the live site only.
- Every page reads and works without JavaScript, and every page is checked for accessibility (WCAG 2.2 AA) in both themes.

### content

#### Added

- Every word on the site lives in `content/`: one Markdown file per page, and one YAML file per talk, paper, project, role, post or album. `content/README.md` lists each folder and its fields, and the build stops on a field it doesn't expect.
- Counts on the site come from the stored items, and GitHub stars and Scholar citations refresh on each deploy.

### media

#### Added

- Photos and films live in Cloudflare R2 at `media.markurtz.com`, never in the repository.
- `mise run web:setup --media <folder>` checks each photo's camera, time and place, repairs what it can into a sidecar, sizes it at four widths, uploads it and records it in `content/media.yaml`. Reruns upload only what changed.
- Photo tags (subject, people and theme) are read from Lightroom keywords and checked against `content/labels.yaml`. The site doesn't show them yet.
- A blurred preview shows behind each photo while it loads.
- The first real photo, Antarctica 1. The other albums show placeholders until their photos are uploaded.

### tooling

#### Added

- Every command is one of nine mise verbs: `setup`, `format`, `clean`, `lint`, `test`, `scan`, `build`, `serve` and `check`. DEVELOPING.md lists them.
- Unit, integration and browser tests at five levels, from a smoke check on each commit to a weekly run in three browsers with accessibility checks. Unit tests cover every line.
- One set of design tokens in `design/tokens.json`, from which every color on the site comes.
- An icon library in `packages/icons`.
- An optional pre-commit hook (`mise run setup --hooks`) and a dev container.

### ci

#### Added

- Pull requests get a quality, test and build pipeline, with the built site as a download. Pushes to `main` deploy it at `/dev/`, and a nightly and a Sunday run go deeper.
- `release.yml` keeps a release pull request current. Merging it tags the release, publishes these notes and deploys the site at the root.
- Security and dependency scans, Renovate updates held for 7 days, and the repository's GitHub settings kept in `.github/settings.toml`.

### licensing

#### Added

- The code is open source under the Apache License 2.0. My public photos and films are CC BY-NC 4.0, and my writing, art and brand are all rights reserved. Every file is marked, and `reuse` checks it.
- A "Request permission" type on the issue form, for anyone who wants to use something that isn't open.

[Unreleased]: https://github.com/markurtz/markurtz/compare/v0.5.0...HEAD
[0.5.0]: https://github.com/markurtz/markurtz/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/markurtz/markurtz/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/markurtz/markurtz/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/markurtz/markurtz/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/markurtz/markurtz/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/markurtz/markurtz/releases/tag/v0.1.0
