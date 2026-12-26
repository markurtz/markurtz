<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Changelog

All notable changes to markurtz are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> [!NOTE]
> Released sections are never edited. `[Unreleased]` may be written by hand, in any grouping. The release pull request (`release.yml`) moves it into `## [X.Y.Z] - YYYY-MM-DD`; when it is empty, the release writes the section from the [Conventional Commit](https://www.conventionalcommits.org/) subjects since the last tag, under Added (`feat`), Changed (`perf`, `refactor`, `revert`) and Fixed (`fix`), with breaking changes marked **Breaking:**. See [DEVELOPING.md](DEVELOPING.md#releasing).

## [Unreleased]

### Changed

- a photo's About panel opens and closes by the browser's own command buttons where it has them, as search does, and a panel the viewer brings in goes by an id of its own
- the page art's script no longer carries the loop and undraw it never ran: a picture plays once on screen, or once each time its card is pointed at, exactly as before
- Studio's map is titled "Studio map" with a description of its own where a search lists it, Home counts reports with papers as a role's card does, and a project with no badge says "Done" in lists as on its page
- the arrow keys of menus and tabs, a menu's place by its button, a download's start and the pause between several, a place block's pictures, a page's share target, an entry's address and the client page's routes are each written once
- Explainers and Notes are one page file, a country and its places are one page file, a photo's page and its embed page share their path list, and the text endpoints share one test
- the blog has one feed, RSS: the Atom and JSON feeds, their links in every page's head and on the Blog page, and their lines in llms.txt are gone
- the Share button copies through the same helper as every other copy button (its result shows for 1.5 seconds, as theirs does)
- the site's six ways of filling a {name} slot are one helper
- the site's style sheets write each breakpoint one way (range syntax; the cards' phone layout now starts at 600px like the rest), take the header's height and what sticks under it from two variables, use the radius tokens, and write the page-top drawing's fade once
- the justified-rows gallery component no page used is gone, with its styles, and so are style rules that matched nothing: a portrait caption, a second trail step, two reduced-motion blocks the tokens already cover, a view-transition block that could not apply, and repeated link-row and hidden rules
- the page drawings' field keeps only the four row motifs and the one strength the pages use; seven unused motifs, two strengths and three values the drawing never read are gone
- Studio's block of client galleries saved on a device is headed Your client galleries, marks each card Client gallery beside its lock, has one Forget for them all under the heading, drops a gallery whose link has expired or was revoked the next time the page loads (asked without opening the gallery, so it is not counted as a visit), and hands the keyboard on after a Forget

### Fixed

- a client gallery's route of places runs in the order its photos were taken, as the site's does, not in the gallery's own order
- a hosted post's place blocks, a section's own picks and map, and pictures nothing names now show, since its body is laid out by the same composer as an album; a section title with Markdown characters in it is a plain heading
- a photo in a hosted post or experiment has its words for screen readers (its record's alt text, else its name); before, every such photo had none
- Escape on an open Share menu, toolbar Filter menu or list filter panel closes only that, not the cook dock under it as well
- a recipe's and the cook dock's Copy list buttons say "Copy failed" when the browser refuses the copy, and "Copied" on the button when it works; before, a refused copy said nothing
- The client portal reads the waits behind "try again in a minute, an hour or tomorrow" from the same place the Worker does, instead of keeping its own copy of the hour.
- A page's data for scripts and search engines is written one way, so text with `</script>` in it can't end the block early; a page's address in link previews is the address search engines are given; the missing page's search box shows only when the search can run; and the site's name in its install card comes from the site settings.
- Counts of one read as one: 1 album, 1 country or region, 1 item on a shopping or materials list and 1 file in a download; a removed filter's button says Remove filter and its name.
- A filter menu's groups are named groups instead of headings out of order, an outside link on a Home card, a compact card and a post's first-ran line says it leaves the site inside the link, the phone menu is a navigation landmark, and profile and video buttons that leave the site carry `noopener`.
- The Posts list has its own words when empty, keeps its feed links and Subscribe there, and no longer links to itself; a recipe's intro is rendered before the page is drawn.
- A very small scaled amount in a recipe reads ⅛ instead of 0, and a time just under an hour reads 1 hr instead of 60 min.
- Cooking timers that end together are announced together, a timer said twice in a row is said again, checks and timers changed in another tab show at once, and a dismissed dock leaves no gap at the foot of the page.
- The dock's Remove button is a full-size target and a long status line is cut with an ellipsis; the footer is one column at every width; styles that repeated a browser default or another rule are gone.
- The dev server reads a burst of saves once and one read at a time, keeps the problems it had when a whole read fails, ignores a file that went away mid-read, and no longer takes a folder beside the content folder for part of it.
- A paper's citations are matched by its whole title words with any HTML code in the title read as a break, the closest title winning; a repository whose stars could not be fetched counts by its stored number; a related card keeps the part of the page its address names; and photos on a page's map are ordered by the clock where each was taken.
- The search, the image library, the recipe parser and the Markdown plugin are runtime dependencies of the site, so the license scan reads them; two unused test libraries are gone; and the stored star and citation counts carry the day they were fetched.
- Home's, the lists' and the section pages' own rows follow the drafts setting, so a preview that shows drafts shows them in those rows too.
- A post's "first ran" address must be a web address, a recipe's video must be a YouTube id and a recipe's source link must be a web address; each now fails the build with the page named.
- HDR photos in a page top's slides, and the cover behind them, show in HDR on a screen that can.
- A page drawing always settles before it is undrawn, a drawing whose page was swapped out by a tab is let go, and a drawing beside a page's title replays when pointed at.
- Home's monogram rests in ink and unmoved once signed, and the five moving page-top drawings use the light theme's marker color in light mode.
- Only a post hosted here is an article in link previews (the Explainers and Notes lists said so too), and a film's preview states the size of the copy it plays.
- A page's prose is rendered again only when the page changed, and the script every page loads has a size limit of its own.
- A list page with a row before its first section, and a section with two links after its cards, now fail the build with the page named.
- The dev server's problem page is filed under Home, a paper's, talk's, role's or software entry's list, and a recipe, experiment, guide or cup weight problem costs only its own pages.
- A `[confirm …]` mark keeps the space it had and gains none, marks in a script or a style are left alone, and a recipe's data for search engines carries no held marks and names its video's thumbnail.
- A map with no pins shows the world, a media host that is not a web address is said so, and a preview whose file could not be read is read again.
- A long year on a timeline no longer takes 12 MB to lay out, and region outlines off the map or too small to see are not drawn.
- Home tints every second section it draws, also when a row is skipped, and held marks show properly in Home's section titles, chip tooltips, a photo's caption and a talk's speaker.
- A table in a post stays a table for screen readers and scrolls in a box of its own, and the privacy page's table style no longer reaches post tables.
- The previous and next arrows under a photo sit on the title's line, and the two links stack on a narrow phone.
- The page behind a dialog or the cooking sheet stays put while it is scrolled, with no sideways shift.
- A client page's timeline is measured again when it shows after a town was picked on the map, a hidden timeline is not read on each scroll, and a section that runs into an unnamed part is named by the part that has a name.
- One broken saved gallery in the browser's storage no longer stops Your client galleries from showing, and a saved gallery's card is no longer taken for a set of photos by the photo viewer.
- Back while a search waits shows the list the address names, a filter value with an equals sign can be removed, a tab opened with Ctrl or a middle click opens in a new tab, a link into a hidden part shows it, a pin with no album no longer adds to a count, and `_word?_` is emphasized in a gallery's words.
- A finished page drawing is no longer measured on every frame it holds still.
- An album named for a place that has a page links there from its first chip, and the Plans filter counts only projects whose plans can be opened.
- The dock on a project guide adds another from Projects and lists materials, and the Projects list keeps the dock.
- One photo left by a client page's filters reads "Share this photo", copy buttons say the result to screen readers, picking out a recipe step's words no longer crosses it off, Toolkit's Clear keeps the keyboard, and a film preview that can't play shows its still again.
- A recipe's tools link to Toolkit where Toolkit shows them, and a film card with no length no longer reads a comma to screen readers.
- A page from the dev server no longer states its length from before its footer line was filled, and a content problem page is sent as it was drawn.
- A blog list with no posts keeps the line and the buttons its page gives the header.
- Tests: the dev server test keeps its copy of the page it breaks under this checkout's own name and puts it back when the file ends; the page-top drawing test fails if its hold stops matching the scripts; the tag filter is tested through the page's own script on markup the page tests pin; no interface string family is exempt from the unused check; the sitemap is read as addresses; the style checks read every stylesheet and the reduced-motion tokens.
- A new draft experiment that has a media record no longer stops the site's build: a build leaves the draft out and no longer calls its record a stray.
- A page a tab band brings in loads the drawings no earlier page showed, so Studio's album cards draw after a switch from Map; a section's first page no longer loads every drawing its other pages might need.
- A visitor who asks for less motion sees the still drawings in both themes: a page top's and an edge picture's black ink turns white on the dark theme, and a card's near-white ink turns dark on the light theme's white card.
- A recipe finds an ingredient's cup weight whatever the case of its name, so "Flour" in a step uses a weight saved as "flour".
- `/lab`, `/studio/albums` and `/studio/places` without their last slash go on to their pages like the forms with it, where they gave a 404: `_redirects` lists each address both ways, a renamed item's old address too.
- The recipe reader reports a YAML mistake as a content problem that names its file, skips hidden and stray folders, stops on a recipe folder that has only one of `page.yaml` and `recipe.cook`, and refuses a time with other words in it or of no length; a number in a step's words keeps the space before a unit that is a word ("30 minutes", where pages showed "30minutes").
- The client page's map no longer leaves its old drawings listening after each filter change, and a drawing that was waiting on the country outlines can't come back over a newer one that found no towns.
- An album or project page's toolbar works on a written page (it stopped the page's script before), gives each tile the width its new order calls for, keeps the Jump to line's mark on the part in view, and hands the keyboard to the next active filter, or the Filter button, when a filter or Clear goes away with its own press; the page's map groups and steps through only the places still showing.
- Download all tells a screen reader how many files are coming each time it is pressed, and leaves the keyboard on the Download button.
- The photo viewer closes a More or download menu left open as it moves to the next photo, and closes a photo's About panel with itself when Back closes it; a click outside the More menu no longer pulls the keyboard back to its button; a client's download menu closes from its own button instead of opening again, and a new-tab or middle press on a choice for a set of photos does nothing.
- A film that has no file yet is told from its record, not its key, so a film in an album gets the film placeholder; its tile opens no viewer, links to its page when it has one, and its poster's description carries no held marks.
- Site search no longer finds a page by its controls: the Share menu, the cook dock, filter panels, the Toolkit's hidden banners, Studio's saved galleries, the blog strip and the "Studio /" parent link are kept out of the index.
- A printed list page keeps its year and group headings; only the Professional page's year rail is left out of print.
- A click beside a photo in the viewer closes it: the photo is as large as it shows, not the whole frame.
- `mise run <verb>` fails when mise can't list the tasks or no project has that verb, instead of passing having run nothing, and a flag's value (`--target`, `--sarif-dir`) reaches every project; the Site manager's end-to-end tests fail when they can't be listed
- a test's copy of the repo has its own `node_modules`, so an install inside it no longer breaks the checkout's
- `mise run setup --settings` fails when GitHub refused a write or the token may not change a setting, and says how many were not applied; `mise run scan --settings` reports labels, rulesets and environments that only GitHub has, checks `settings.toml` more closely, and counts only Renovate's own dashboard issue
- a release whose code can't go live with either its own or the live content fails, instead of deploying nothing and passing
- a forced release version must come after the last release and not be tagged already
- a patch release's changelog section is carried back to `main` once, in version order, and the changelog check allows a patch on an older line to be dated after a newer release
- a waiting release, deploy, scan or failure notice is no longer dropped when a newer run queues behind it; production deploys from a release and from content share one queue, the nightly deploy to dev waits for CI, and a re-run of a pull request's checks is not cancelled by a new push's run
- the yearly policy review looks for this year's issue only, and a passing run with no open failure issue no longer lists its jobs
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
- the build's unused-style check reads every class family, nested rules and `[data-*]` selectors, and counts a class as used only where code names one (a class value, a `classList` call, a selector), not because its name is a word in page text or in some other string; the color check reads custom properties, background images, `color()`, colors inside data URIs and the styles in SVG files, and runs when only a shared package changed
- the Sort menu's label can't overlap its value at any text size, and its arrow follows the theme
- a Studio card carries its title and link once, and the link on the photo keeps what the framed one has; an album with no photos yet says so on its Timeline, and the tab counts only photos the timeline shows; a guide's tool links in the Build dock work from any page; a page with two maps no longer shares their shape ids; a new drawing with no group draws on the plain field instead of failing
- a place page links a photo it can't find in its album to the album instead of to its first photo, and the build reads each list's, album's, timeline's and Toolkit's look-ups once
- a recipe's More recipes and a project's More from the lab show the ones that share a tag, then its course or type, newest first, instead of the same first three on every page
- an experiment can have photos: its media record is checked against it, its first cover is its link preview, and the build no longer refuses the record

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
- the Site manager's foot has Changes and Publish. Changes lists what differs from the live site as a card for each page, its changes grouped as Top, Body, Pictures, Page settings and Files, with the checks that fail and the held marks, and Undo or Undo all for each field and file. Publish uploads the staged pictures, sends the changed content files as a `content:` pull request that merges itself once its checks pass, and follows it until it is live. It never touches code, `main` or the checked-out branch
- Changes says what changed in plain words, by page, then Pictures, Page and Photo files, with the site settings apart: pictures added or taken off, words, places, times or tags set on so many pictures, a fact's old and new value, never a file name; every line has its own Undo, in view and kept in reach by keyboard, and one count everywhere includes the picture edits waiting for the originals
- Publish takes a page at a time: Changes ticks every page by default, and a page goes with what it needs (the settings it uses, a page it names, both halves of a page moved, the pages that stop naming one taken away), said beside its tick; the foot's Publish says what it sends, and a draft with facts still to confirm stays here with Fill in first. Content pull requests leave the AI boxes unticked, to fill in on the pull request
- Needs you lists blocked pictures by reason and guesses to check, page by page, with drafts and empty albums, each opening where to fix it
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
- Settings in the panel: Writes go to (Production or Dev), Storage (Verify uploads, Delete old copies and Repair site data, each looked at first, Production only), Faces (tag every picture a face is in, picked a picture at a time) and Tags (rename, merge or retire a tag across the attached folders and the site's records, and who has a model release)
- the Site manager's menu has Needs you (failing checks, held marks and draft pictures across the site), History (a page's saves, publishes and commits) and Activity
- `MEDIA_CHECK=1` makes any site build look for every file the media records name on the media host, as the deploy build always does; CI's build sets it, so a pull request that names a file not yet uploaded fails
- a page's pictures in the Site manager panel, in three stages: Choose (tick what goes on the site), Fill in and Publish. List, Grid and Time and place share one bar to group, sort, filter and search, and a selection brings a bar to set words, tags, a place or a time shift for all of them. One picture opens as a screen of its own, in place under its row or in a drawer, by the panel's width, and says where the site uses it. Web copies are made in the background as pictures are ticked and edited, so the dev site shows the page as it will be; edits to the photo files wait for Publish, which writes them into the originals first, and Discard takes them off the dev site again. A picture with a point but no town shows its degrees and says a town is needed
- only the pictures ticked for a page or client gallery go up: the Site manager keeps each one's ticked list on this machine, beside its held edits, and a new file waits unticked. A page already on the site starts with its pictures there ticked, and the rest unticked: ticks made by hand under the old settings (`take:`) aren't carried over. Two pictures of one file name in two folders are two pictures, each ticked by itself. A picture on the site comes off only once it is unticked, listed as leaving at the next send, and Undo of that change in Changes ticks it again; a ticked file renamed or moved stays ticked by its pixels, and two tabs ticking at once can't undo each other's ticks. Every file in an attached folder is listed, and the list says how many files it doesn't show
- more picture work in the Site manager panel: Add pictures shows each folder's folders inside with their counts; a film plays in its details; edits made on the site while a picture's folder was away wait for Save edits once it is back; the old folder settings from `.env` can move without the folders not plugged in; a long job shows at the foot with how far it has got and Stop; and a page's History lists its pictures' edits, each with Undo, which shows what goes back first
- a Sync or Send names any words on the site that a file's own words would replace or take off, and the web copies made in the background leave those files for Send, so nothing typed on the site goes quietly
- a cover, a section's hand pick or a block's place can name a picture that hasn't gone up yet, by its fingerprint: the build and the checks pass over it until it has, and the send that puts the picture up writes its number in its place
- the Site manager reads a page's pictures as its held edits make them: each says whether it is on the site, going up, blocked (with what it needs: a time, a zone, a place or words), or off, and why; whether it is too small for the site's smallest copy; and the page counts each
- the Site manager's Facts row: a form for a page's own facts, drawn from the site's rules for its kind (text, dates, numbers, switches, label menus in the label's words, page pickers by title, links, titles with their own dates, tables), written into `page.yaml` as typed and held with the site's own reason when a value would be refused; entries with no page of their own (a role, a paper, a talk) get the same form; a field that names something offers only what the site takes: gear is picked from Toolkit's names, a role's work from software, paper, talk and project pages, and a plans file only by a number the page shows
- the Site manager edits a recipe's or a build guide's Cooklang in the panel, highlighted, the page following each pause, and turns a pasted recipe into Cooklang to tidy
- the Site manager edits Toolkit's gear rows: each kind of gear, its summary, its groups of things in use with why each is worth it, and what's no longer used
- the Site manager's Settings: each list of labels with the pages that use each value, to add, rename, merge into another (every page and filter that uses it changes in one go) or take out once unused; and the weights table for recipes' metric switch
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

- an edit never touches a RAW file: its words, place, time and tags go into the XMP sidecar beside it, made when it has none, and an undo takes them out of it again. Settings › RAW files has a switch, off at first, to write the RAW too (`writeRaw: true` in the Site manager's settings file). A sidecar's GPS place is read back
- **Moving from 0.4.0:** the content in this repo is already moved to one folder per page, each with its `page.yaml` in the short form and its `media.yaml`, with labels and weights in `site.yaml`; content written by hand for 0.4.0 needs the same layout (the content guide shows it). A client gallery's `gallery.yaml` with only `title`, `place`, `date` and `cover` reads as before; one laid out with `intro`, `sections` and `blocks` opens as converting on the Clients page until Convert rewrites it, keeping the old file beside it. On its first start, `manage` moves each folder's `.media.yaml` and the `MEDIA_LIBRARY` and `MEDIA_TIMELINE` lines of `.env` into its own settings; move the ignored `tools/media/.local` and `tools/media/.clients` folders to `tools/manage/` by hand
- the Site manager no longer has routes for the old media window that nothing used: changes, cloud arrange and stamp, location history stays, album rename and switch, and the catalog list and history
- **Breaking:** a client gallery's `gallery.yaml` lays out its page in the short form every `page.yaml` uses (`flow`, `top`, `covers` and `body` rows), edited on the gallery's Page screen with the page's own rows. One in the old form, or with layout edits still waiting from the Page view, is shown as converting leaves it and changes only when Convert is pressed, which keeps `gallery.old.yaml` and `pages.old.json` beside them and keeps the new file only if it lays out the very same page. A Send refuses while old edits wait; galleries already sent stay as they are for their clients
- the GitHub profile README is two lines: who I am, the projects I created (the pinned software, in its order) and what I'm working on now, then markurtz.com. Its writing, talks and links lists are gone
- **Breaking:** every album, project, recipe and hosted post is a folder of its own, holding its `page.yaml` (its facts and how its page is laid out) and its media record as `media.yaml`; recipes keep their steps in `recipe.cook`. Records left `src/content/media/`, a page's covers moved from its record to its `page.yaml`, dates are `date` and `until`, and the page checks stop the build when a page names a picture, tag, place or camera its record doesn't have
- **Breaking:** hosted posts are no longer MDX: a post's words are the `text` and `section` rows of its `page.yaml`
- **Breaking:** every page is a folder holding its `page.yaml`, and the folder is its address: software, papers, talks, jobs and schools, posts published elsewhere, Home, the list pages and the plain pages all moved there from `software/`, `research/`, `talks/`, `roles/`, `education/`, `posts/` and `pages/en/`. `toolkit.yaml` and `accessibility.yaml` are Toolkit's and Accessibility's `page.yaml`, and `labels.yaml` is `site.yaml`'s `labels`, beside each list page's `filters` and the recipe `weights`
- **Breaking:** `page.yaml` is written in a short form: the shared keys, then `top`, `covers`, the kind's own keys under `facts`, and `body`, one ordered list of rows (`section`, `text`, `note`, `media`, `place`, `cards`, `gear`, `cook`) that need no ids. Home and the list pages show other pages through `cards` rows, by hand or every entry of a kind, and Toolkit its gear through `gear` rows. Software is `title`, `summary`, `date` and `priority`, with `repo: owner/name`, or `owner` for one with no repository
- **Breaking:** `packages/page-format` is `packages/content` (`@markurtz/content`), and holds the kind registry, the short form and `site.yaml`'s schema besides the page format
- Home, the list pages and the plain pages are drawn from their `page.yaml` rows in order: Home's sections and cards can be added, removed and reordered, a list can be narrowed with `where` and cut with `limit`, a section's link comes from its title, and a row a page can't show stops the build
- what each kind of page's body takes is one set of rules in `@markurtz/content`: the site refuses a page that breaks them, and the Site manager offers only what fits
- the content guide (`apps/web/src/content/README.md`) is written from the kind registry: each kind's folder, the page document, the body rows, each kind's facts and the settings
- **Breaking:** the `media` command is gone; the Site manager does its work. It lives in `tools/manage` as `@markurtz/manage`, starts with `manage`, and its block and commit scope are `manage` (#122)
- **Breaking:** the site's own pictures are Home's media: `photos.yaml` and `src/assets/photos` are gone, and Home's first cover is the portrait Home and About show (none until one is set). Content is `apps/web/src/content` alone
- Sync stages a site page's pictures on this machine instead of uploading them; Publish uploads them. Client galleries still go straight to the client bucket. A page's layout, a client gallery's too, is written at once
- **Breaking:** the Site manager opens on the site rather than its own page: its address is `/_manage/start`, and `--hot` is gone (the dev server redraws as files change)
- **Breaking:** a folder's settings moved from `.media.yaml` to the app's own settings, and "Local only" folders are gone: the app writes any old ones to `.local/moved.txt` and shows them in the album overview
- **Breaking:** the `media` command's earlier change history is not carried over, and the folder-wide fixes of tags, words and formats are gone
- markurtz.com runs the newest release's code, from that release's own config, with the content on main: a merge that changes content alone goes live by itself, with no release, and code waits for a release. Content that the released code can't build, or that still has a held fact, waits with one "Content waiting on a release" issue
- the old /dev/ build is gone; dev.markurtz.com is the preview
- client photos are private and revalidated (no-cache with an ETag); originals, zips and share previews are never stored
- the client API limits each link to 100 new shares a day on top of 30 an hour, and says when to try again
- every CI job runs behind the firewall without sudo, except the ones that install browsers
- the Site manager's Settings is one page in three sections with an index, Pictures first, then Site labels and Recipes. Each list of labels is named by its form field, an organization or a slug reads as its words, and a grams value that isn't a number above 0 says why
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
- the Site manager judges a picture as blocked by its edits waiting as well as its file, and says why in a few words that stay inside its own tile or row ("Needs a place +1", "Needs an export +2"), with every reason on the hover and on the picture's own screen; a best guess reads "Guess"
- every control in the Site manager's panel is at least 24 px to press, its hint icons, counts and placeholders read at 4.5:1 in both themes, and a hint's words draw over any row or panel edge. A window too narrow for the site beside the panel can set the panel aside to see the site, and a save's reload no longer shows the site full width for a moment
- the Site manager judges a picture as blocked by its edits waiting as well as its file, and says why in a word beside the icon ("Needs a place and words"); a best guess reads "Guess"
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
- every control in the Site manager's panel is at least 24 px to press, its hint icons, counts and placeholders read at 4.5:1 in both themes, and a hint's words draw over any row or panel edge. A window too narrow for the site beside the panel can set the panel aside to see the site, and a save's reload no longer shows the site full width for a moment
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
- Site manager: on an album or a project, a picture that is ticked but not on the site yet can be picked for a section by hand or chosen as a cover; it is marked "Not on the site yet" and takes its number once it is sent.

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
