<!-- The tables between `guide:` markers are written by .mise/tasks/repo/lib/readme.ts from packages/content/src/kinds.ts and src/content/site.yaml: edit those, then run `mise run format`. The words around them are written here. -->

# Content

Every word, entry and photo the site shows lives here. Each page is a folder holding a `page.yaml`, and the folder is its address: `professional/software/guidellm/page.yaml` is the entry at /professional/software/guidellm, and `about/page.yaml` is /about. The build reads each one, checks it against its kind, and stops on any problem, naming the file and key. Adding a page needs no code: add a folder and run `mise run check`.

## Folders

<!-- >>> guide:folders -->

| Where | Shown at | Beside page.yaml | What it holds |
|---|---|---|---|
| `src/content/page.yaml` | `/` | `media.yaml` | Home: its top and its sections of cards. |
| `src/content/professional/experience/<slug>/page.yaml` | its card, which opens as details | nothing else | A job or a school, on the Professional page: a card only. |
| `src/content/professional/software/<slug>/page.yaml` | its card, which opens as details | nothing else | An open-source project I lead or work on, on the Software page: a card only. |
| `src/content/professional/research/<slug>/page.yaml` | its card, which opens as details | `media.yaml` | A paper or patent, on the Research page: a card only. |
| `src/content/professional/speaking/<slug>/page.yaml` | its card, which opens as details | `media.yaml` | A talk, on the Speaking page: a card only. |
| `src/content/lab/projects/<slug>/page.yaml` | `/lab/projects/<slug>` | `guide.cook`, `media.yaml` | A Lab project: a build, a design or code, or more than one of them. |
| `src/content/lab/recipes/<slug>/page.yaml` | `/lab/recipes/<slug>` | `recipe.cook`, `media.yaml` | A recipe: its page and its Cooklang file. |
| `src/content/lab/experiments/<slug>/page.yaml` | `/lab/experiments/<slug>` | `media.yaml` | An experiment: what I wanted to know, what I tried and what happened. |
| `src/content/studio/albums/<slug>/page.yaml` | `/studio/albums/<slug>` | `media.yaml` | A photo album: one trip or place, its story, its photos and its film. |
| `src/content/blog/posts/<yyyy-mm>-<slug>/page.yaml` | `/blog/<slug>` | `media.yaml` | A post the site hosts: its words are its body rows. |
| `src/content/blog/posts/<yyyy-mm>-<slug>/page.yaml` | its card, which opens as details | nothing else | A post published elsewhere, listed on the Blog page with a link to it: a folder like a hosted post's, with `source` in its facts and no body. |
| `src/content/site.yaml` | | | The settings pages share: the labels, each list page's filter groups and the recipe weights (Settings, below). |

<!-- <<< guide:folders -->

A hosted post's folder keeps the month it ran in front of its slug, and the site leaves the month out of its address. A post published elsewhere sits beside them, told apart by the `source` in its facts.

The site's other pages have a folder of their own each, with nothing beside `page.yaml`: <!-- >>> guide:pages -->`professional`, `professional/software`, `professional/research`, `professional/speaking`, `lab/projects`, `lab/recipes`, `lab/experiments`, `studio`, `studio/clients`, `studio/clients/terms`, `blog`, `blog/explainers`, `blog/notes`, `about`, `toolkit`, `colophon`, `privacy`, `accessibility`, `404`, `link-expired`<!-- <<< guide:pages -->.

## Held facts

A fact that isn't settled yet is marked, never guessed silently. Preview builds show the marks, and markurtz.com never does: content with one waits instead of going live (`node .github/scripts/release.mjs held --content` lists them), and a release stops while any is left in code (`node .github/scripts/release.mjs held`).

| Mark | Means | Shown as |
|---|---|---|
| `⟦text⟧` | a guess: the words are shown, to be confirmed | the words, underlined in amber |
| `[confirm what]` | a missing fact | a small amber tag |

## The page document

Every `page.yaml` takes these keys, in this order. A kind may narrow one (a post's `date` is a day) or need one (a software entry's `summary`); its own keys go under `facts`.

<!-- >>> guide:keys -->

| Key | What it is |
|---|---|
| `title` | Its title, as shown. The only key every page needs. |
| `summary` | One line on it, under its title, on its card and in its link preview. |
| `date` | When it was, or began: YYYY, YYYY-MM or YYYY-MM-DD. |
| `until` | When it ended, for a span, written like date. |
| `tags` | What it's about: its filters on the site. |
| `draft` | Left out of every page while set. |
| `pin` | Shown first, with a pin, in its list. |
| `priority` | How large its card is in its list: 1 (the default), 2 or 3. |
| `top` | How its page opens: `behind` (the cover fills the top), `film`, `side` or `plain`. Each kind has its own default; Home and the site's own pages open with their drawing, which is theirs alone and not written. |
| `covers` | The pictures its top shows, by their numbers in its media.yaml. The first is its card's picture and its link preview; more cross-fade in turn. |
| `facts` | Its kind's own keys (Facts by kind, below). |
| `body` | Its page, top to bottom: one row per section, text, note, picture run, place, cards, gear list or Cooklang file (Body rows, below). |
| `rest` | `hidden` leaves Everything else off the page: the pictures no section took. Written after body. |

<!-- <<< guide:keys -->

## Body rows

`body` is one list, top to bottom. Each row starts with the word that says what it is, and the row's words or its list follow that word: `- text: Some words.`, `- section: On the water`, `- cards: software`. Every row but a section's may also take an `id`, a `width` (1 to 3, 3 by default) and where it sits on a page laid out by time: `after` or `before` a picture, at a `time`, or at its section's `end`.

<!-- >>> guide:rows -->

| Row | Its other keys | What it is |
|---|---|---|
| `section` | `from`, `to`, `places`, `who`, `what`, `scene`, `camera`, `kind`, `items`, `look` | Starts a section, with its title as the row's words. On a page laid out by time it takes the pictures its rule matches (`from`, `to`, `places`, `who`, `what`, `scene`, `camera`, `kind`; every part given must match), and `items` picks pictures by hand on top of them. A picture goes to the first section that takes it. On a written page it takes only `items`. Its `look` lays its pictures out: `grid` (the default), `row`, `wide` or `map`. |
| `text` | none | Words, in Markdown. On an album, project or recipe the first text row is the page's intro, under its top. |
| `note` | none | A note, in Markdown, set apart from the words. |
| `media` | `caption` | Pictures or films, by their numbers in media.yaml (`media: [3, 4]`), with an optional `caption`. |
| `place` | `look` | A place on a map: `page`, `nearby`, a section, or places named by hand, with a `look` (`line`, `route-line`, `map-card`, `route-map` or `text-card`). |
| `cards` | `more`, `filters`, `where`, `limit` | A run of other pages as cards: addresses picked by hand, each with its own line when it's worded differently from that page's summary, or a kind's name for every entry of it, narrowed by `where`, cut by `limit` and filtered by the `filters` groups named in site.yaml. `more` is a link under them, in Markdown. |
| `gear` | `summary`, `hidden`, `groups`, `past` | A list of gear, by group, with a `summary` and what I used to have (`past`); `hidden` names gear kept off the page. |
| `cook` | none | Where the Cooklang file beside page.yaml shows (`recipe` or `guide`); without a cook row it shows first. |

<!-- <<< guide:rows -->

## Facts by kind

Each kind's own keys, written under `facts`. A shared key a kind narrows is listed with them, and is still written at the top of the file.

<!-- >>> guide:facts -->

### toolkit

| Key | Required | Takes | What it is |
|---|---|---|---|
| `updated` | yes | text | When the list was last brought up to date, shown under the title. |

### colophon

| Key | Required | Takes | What it is |
|---|---|---|---|
| `faces` | yes | a list of a list of text | The typefaces: each one's token, its name and what it sets. |
| `swatches` | yes | a list of a list of text | The colors: each one's name and its value. |
| `build` | yes | a list of a list of text | What the site is built with: what it does, the tool, its icon and its address. |

### privacy

| Key | Required | Takes | What it is |
|---|---|---|---|
| `collected` | yes | a list of a list of text | What the site keeps: each thing, why, and for how long. |

### accessibility

| Key | Required | Takes | What it is |
|---|---|---|---|
| `reviewed` | yes | text | When the statement was last reviewed, shown under the title. |
| `target` | yes | text | The standard the site aims for. |
| `testing` | yes | a list of text | How the site is tested, one line each. |
| `limitations` | yes | a list of text | What is known not to work yet, one line each. |
| `report` | yes | text | How to report a problem. |
| `issue` | yes | text | The report button's words. |

### experience

| Key | Required | Takes | What it is |
|---|---|---|---|
| `date` | yes | a day, such as 2024-06-12, or a month or a year until the day is known | When it was, or began: YYYY, YYYY-MM or YYYY-MM-DD. |
| `until` | no | a day, such as 2024-06-12, or a month or a year until the day is known | When it ended, for a span, written like date. |
| `school` | no | `true` | A school, listed under Education. |
| `titles` | yes | a list of text or fields: `title`, `when` | Each title held there, newest first. |
| `bullets` | no | a list of text | What I did there, one line each. |
| `built` | no | a list of a software, paper, talk or project page's address | What I made there, by address. |

### software

| Key | Required | Takes | What it is |
|---|---|---|---|
| `date` | yes | a day, such as 2024-06-12, or a month or a year until the day is known | When it was, or began: YYYY, YYYY-MM or YYYY-MM-DD. |
| `summary` | yes | text | One line on it, under its title, on its card and in its link preview. |
| `tags` | no | a list of text | What it's about: its filters on the site. |
| `priority` | no | `1` or `2` | How large its card is in its list: 1 (the default), 2 or 3. |
| `repo` | no | a GitHub repository, such as vllm-project/guidellm | Its repository on GitHub, `owner/name`: the card shows and links it. |
| `owner` | no | text | For one with no repository of its own: the account it was made under, shown before its title. |
| `kind` | yes | one of the software.kind labels | What kind of entry it is. |
| `role` | yes | one of the software.role labels | What I was on it. |
| `lang` | no | one of the software.lang labels | Its main language. |
| `status` | yes | one of the software.status labels | Where it stands, shown as a badge. |
| `stars` | no | a whole number | Its GitHub stars, saved for builds that don't fetch them. |
| `org` | yes | one of the orgs labels | The organization it was for: one of the `orgs` labels. |
| `closed` | no | `true` | Not open source: the card links to `url`, or nowhere. |
| `url` | no | an https address | Where it lives. |

### research

| Key | Required | Takes | What it is |
|---|---|---|---|
| `date` | yes | a day, such as 2024-06-12, or a month or a year until the day is known | When it was, or began: YYYY, YYYY-MM or YYYY-MM-DD. |
| `summary` | no | text | One line on it, under its title, on its card and in its link preview. |
| `tags` | no | a list of one of the research.topic labels | What it's about: its filters on the site. |
| `kind` | yes | one of the research.kind labels | What kind of entry it is. |
| `authors` | yes | text | Its authors, as printed. |
| `venue` | yes | text | Where it was published or given. |
| `cites` | no | a whole number | Its Google Scholar citations, saved. |
| `org` | yes | one of the orgs labels | The organization it was for: one of the `orgs` labels. |
| `links` | no | named values | Its links elsewhere by label, or a file of its own by number in media.yaml. |
| `result` | no | text | One line on what came of it. |

### talk

| Key | Required | Takes | What it is |
|---|---|---|---|
| `date` | yes | a day, such as 2024-06-12, or a month or a year until the day is known | When it was, or began: YYYY, YYYY-MM or YYYY-MM-DD. |
| `summary` | no | text | One line on it, under its title, on its card and in its link preview. |
| `priority` | no | `1` or `2` or `3` | How large its card is in its list: 1 (the default), 2 or 3. |
| `tags` | yes | a list of one of the talks.kind labels | What it's about: its filters on the site. |
| `venue` | yes | text | Where it was published or given. |
| `yt` | no | text matching `^[\w-]{11}$` | Its YouTube video's id. |
| `img` | no | a file of the page's own by number, or a site picture such as home/01 | Its picture when there's no recording yet. |
| `event` | no | an https address | The event's page. |
| `eventKind` | no | `event`, `session`, `episode`, `post` | What the event link is: an event page (the default), a session, an episode or a post. |
| `org` | yes | one of the orgs labels | The organization it was for: one of the `orgs` labels. |

### project

| Key | Required | Takes | What it is |
|---|---|---|---|
| `date` | yes | a day, such as 2024-06-12, or a month or a year until the day is known | When it was, or began: YYYY, YYYY-MM or YYYY-MM-DD. |
| `summary` | yes | text | One line on it, under its title, on its card and in its link preview. |
| `tags` | no | a list of one of the projects.tag labels | What it's about: its filters on the site. |
| `yt` | no | text matching `^[\w-]{11}$` | Its YouTube video's id. |
| `type` | yes | one of the projects.type labels | What kind of project it is. |
| `gear` | no | a list of a name on Toolkit | The tools it uses, by their names on Toolkit. |
| `build` | no | fields: `status`, `materials`, `time`, `dims`, `cost`, `link` | The part of a project that was built: its badge, materials, time, size, cost and a link. |
| `design` | no | fields: `status`, `plans`, `files`, `link` | The part of a project that is a design: its badge, its plans (`soon`, an address or a file by number in media.yaml), its files and a link. |
| `code` | no | fields: `status`, `link` | The part of a project that is code: its badge and a link. |
| `steps` | no | named values | A photo for a guide step: the step's number, then the photo's number in media.yaml (`3: 7`). |

### recipe

| Key | Required | Takes | What it is |
|---|---|---|---|
| `course` | yes | one of the recipes.course labels | The course it's listed under on Recipes. |
| `group` | no | one of the recipes.group labels | A smaller heading within its course, such as chicken. |
| `tags` | no | a list of one of the recipes.tag labels | What it's about: its filters on the site. |
| `video` | no | text matching `^[\w-]{11}$` | Its video on YouTube, by id. |
| `gear` | no | a list of a name on Toolkit | The tools it uses, by their names on Toolkit. |

### experiment

| Key | Required | Takes | What it is |
|---|---|---|---|
| `tags` | no | a list of one of the experiments.tag labels | What it's about: its filters on the site. |
| `status` | yes | one of the experiments.status labels | Where it stands, shown as a badge. |
| `question` | yes | text | One line: what I wanted to know. |
| `setup` | yes | text | What I tried, in Markdown. |
| `result` | no | text | What happened, in Markdown. |
| `related` | no | a list of a page's address, such as /professional/software/guidellm | Pages it goes with, by address. |

### album

| Key | Required | Takes | What it is |
|---|---|---|---|
| `summary` | yes | text | One line on it, under its title, on its card and in its link preview. |
| `tags` | yes | a list of one of the studio.kind labels | What it's about: its filters on the site. |
| `region` | yes | one of the studio.region labels | The part of the world it's in. |
| `place` | yes | text | Where it was, as shown. |
| `area` | no | text | The area within the place, as shown. |
| `when` | no | text | Its dates as shown, when date and until can't say them. |
| `camera` | yes | text | The camera it was shot on. |
| `lenses` | no | text | The lenses used. |
| `editor` | yes | text | What it was edited in. |
| `manyTrips` | no | `true` | Made over more than one trip. |
| `yt` | no | text matching `^[\w-]{11}$` | Its YouTube video's id. |

### post

| Key | Required | Takes | What it is |
|---|---|---|---|
| `date` | yes | one day, such as 2025-06-20 | When it was, or began: YYYY, YYYY-MM or YYYY-MM-DD. |
| `section` | yes | one of the posts.section labels | The blog section it's listed under. |
| `sub` | yes | one of the posts.sub labels | The topic it's listed under. |
| `img` | no | a file of the page's own by number, or a site picture such as home/01 | Its card's picture, by its key, such as home/01 for one of Home's. |
| `org` | no | one of the orgs labels | The job or school I wrote it in, when its date picks the wrong one: Professional counts it there, and the Blog's Written at filter finds it. Left out, a professional post goes to the job its date falls in. |
| `read` | no | a whole number | Minutes to read; 4 when it isn't given. |
| `list` | no | `explainers`, `notes` | The blog list it also shows in: `explainers` or `notes`. |
| `first ran` | no | text | Where it first ran, as a Markdown link (`[Medium](https://…)`), or the name alone when no copy is online: the post says so, and points search engines at the original. |

### external

| Key | Required | Takes | What it is |
|---|---|---|---|
| `date` | yes | a day, or a month when the day isn't known | When it was, or began: YYYY, YYYY-MM or YYYY-MM-DD. |
| `section` | yes | one of the posts.section labels | The blog section it's listed under. |
| `sub` | yes | one of the posts.sub labels | The topic it's listed under. |
| `org` | no | one of the orgs labels | The job or school I wrote it in, when its date picks the wrong one: Professional counts it there, and the Blog's Written at filter finds it. Left out, a professional post goes to the job its date falls in. |
| `source` | yes | text | Where it was published, such as a company blog. |
| `url` | no | an https address | Where it lives. |
| `archived` | no | `true` | No copy is left online: listed with no link and an Archived label. |
| `img` | no | text | Its card's picture, by its key, such as home/01 for one of Home's. |
| `read` | no | a whole number | Minutes to read; 4 when it isn't given. |
| `list` | no | `explainers`, `notes` | The blog list it also shows in: `explainers` or `notes`. |

<!-- <<< guide:facts -->

## Settings

`site.yaml` holds the settings pages share.

### Labels

A key that takes a label must use one from `labels`. Add a label there first; any other value fails the build. A list written as `value: words` gives the words pages show for each value.

<!-- >>> guide:labels -->

| List | Labels |
|---|---|
| `orgs` | red-hat, neural-magic, burst, aisle411, answers, mueller-prost, washu, fontbonne, personal |
| `software.kind` | library, tool, app, models |
| `software.status` | Active, In progress, Archived, Retired |
| `software.lang` | Python, Rust, Java, C#, PHP, TypeScript, VB.NET |
| `software.role` | Creator, Co-creator, Lead |
| `research.kind` | Paper, Patent, Report |
| `research.topic` | quantization, speculative decoding, sparsity, pruning |
| `talks.kind` | talk, lecture, webinar, podcast |
| `projects.sub` | builds, designs, code |
| `projects.type` | woodworking, 3d-printing, electronics |
| `projects.tag` | furniture, time-lapse, video, storage, open format, plans, 3d printing, rig |
| `projects.badge` | In progress, Coming soon, Done (for now) |
| `studio.region` | Polar, Europe, Americas, Africa and Middle East, Asia and Oceania |
| `studio.kind` | photo, travel, video |
| `recipes.course` | main, side, salad, bread, starter, sauce, breakfast, dessert, drink |
| `recipes.group` | chicken (Chicken), beef (Beef), turkey (Turkey), pork (Pork), fish (Fish), pasta (Pasta), vegetarian (Vegetarian), flatbread (Flatbreads), potatoes (Potatoes), vegetables (Vegetables), rice-and-beans (Rice and beans) |
| `recipes.tag` | weeknight, make-ahead, grill, smoker, one-pan, thanksgiving |
| `recipes.diet` | vegetarian, vegan, gluten-free, dairy-free, nut-free |
| `experiments.status` | Running, Done, Dropped |
| `experiments.tag` | none yet |
| `posts.section` | professional, lab, studio |
| `posts.sub` | software, research, projects, recipes, experiments, travel |
| `media.who` | none yet |
| `media.what` | none yet |
| `media.scene` | none yet |

<!-- <<< guide:labels -->

### Filters

Each list page's filter groups, by the kind it lists: the group's name in the page's address, its heading in the Filters panel, and the values it offers in order with the words each shows. A group with no values offers what the entries give themselves. A list page's `cards` row names the groups it shows.

A filter value is often a label, but its words are written only here, never in `labels` as well, so the two lists can't disagree. Renaming or merging a label (in the Site manager's Settings, or by hand) must update the filter values that use it in the same change.

<!-- >>> guide:filters -->

| Kind | Group | Heading | Values |
|---|---|---|---|
| `software` | `role` | Built at | from the entries |
| `software` | `lang` | Language | Python, TypeScript, Java, C#, PHP, VB.NET |
| `software` | `status` | Status | Active, Archived, Retired |
| `software` | `kind` | Kind | library (Libraries), tool (Tools), app (Apps), models (Models), not-public (Not public) |
| `research` | `role` | Written at | from the entries |
| `research` | `kind` | Kind | conference (Published), preprint (Preprints), patent (Patents), report (Reports) |
| `research` | `topic` | Topic | quantization (Quantization), speculative decoding (Speculative decoding), sparsity (Sparsity), pruning (Pruning) |
| `talk` | `role` | Given at | from the entries |
| `talk` | `kind` | Kind | talk (Talks), webinar (Webinars), lecture (Lectures), podcast (Podcasts) |
| `talk` | `slides` | Slides | with-slides (With slides) |
| `project` | `type` | Type | woodworking (Woodworking), 3d-printing (3D printing), electronics (Electronics) |
| `project` | `status` | Status | In progress, Coming soon, Done (for now) |
| `project` | `plans` | Plans | with-plans (With plans) |
| `project` | `tag` | Has | video (Video) |
| `recipe` | `course` | Course | main (Mains), side (Sides), salad (Salads), bread (Breads), starter (Starters), sauce (Sauces), breakfast (Breakfast), dessert (Desserts), drink (Drinks) |
| `recipe` | `tag` | Cooking | weeknight (Weeknight), make-ahead (Make ahead), one-pan (One pan), grill (Grill), smoker (Smoker), thanksgiving (Thanksgiving) |
| `recipe` | `diet` | Diet | vegetarian (Vegetarian), vegan (Vegan), gluten-free (Gluten-free), dairy-free (Dairy-free), nut-free (Nut-free) |
| `experiment` | `status` | Status | Running, Done, Dropped |
| `album` | `region` | Region | Polar, Europe, Americas, Africa and Middle East, Asia and Oceania |
| `post` | `role` | Written at | from the entries |
| `post` | `section` | Section | professional (Professional), lab (Lab), studio (Studio) |
| `post` | `sub` | Topic | software (Software), research (Research), projects (Projects), recipes (Recipes), experiments (Experiments), travel (Travel) |

<!-- <<< guide:filters -->

### Weights

`weights` gives the grams in one US cup of an ingredient, for the metric switch on recipe pages. A recipe can give its own in its Cooklang facts, which wins.

## Media and tags

Each page with photos, films or files has a media record beside its page document, `media.yaml`, such as `studio/albums/antarctica/media.yaml`. It lists the page's files by number, which is also their folder on the media host (`studio/albums/antarctica/01`), with each one's sizes, facts, alt text and tags, and every run that changed it. Pages use the files by number: a picture in a `media` row or `covers`, a paper's PDF in its `links`. The Site manager keeps the records (tools/manage/README.md); edit one by hand only to fix a typo. A file's tags come from site.yaml's `media` lists. The site's own pictures, such as the portrait, are Home's: `media.yaml` at the top of the content folder, its first cover the portrait Home and About show. DEVELOPING.md has the steps.

## Walkthroughs

Each change goes live when it merges to `main`, with no release, as long as the released code builds it; `dev.markurtz.com` shows it too (DEVELOPING.md, How publishing works). The Site manager (tools/manage/README.md) makes each of these changes from the page itself; by hand they are:

### Write a hosted post

1. Copy `src/content/blog/posts/_example/` to `src/content/blog/posts/<yyyy-mm>-<slug>/`. A folder whose name starts with `_` is never built, and the post's address is `/blog/<slug>`.
2. Fill in `page.yaml`: `title`, `summary` and `date` (its day), and under `facts` its `section` and `sub`, which take labels from site.yaml's `posts` lists.
3. Write the post as its `body` rows: `text` rows in Markdown, a `section` row for each heading, and `media` rows for its pictures by their numbers in its `media.yaml` (`media: [3, 4]`, with a `caption`).
4. Run `mise run serve`, read it on the Blog page, then run `mise run check` and commit.

A post published elsewhere is a folder like a hosted post's, with no body and with `source` and `url` (or `archived: true`) in its facts.

### Add a Lab project

1. Add `src/content/lab/projects/<slug>/page.yaml`, with the keys under project above. `tags` take labels from site.yaml's `projects.tag` list.
2. Give its facts a `build:`, `design:` or `code:`, or more than one: each is a part of the project, even as `{}`. A part's `status` takes a `projects.badge` label; a build also takes `materials`, `time`, `dims` and `cost`, and a design `plans` and `files`. The tools a build uses come from its guide (`guide.cook`), where each is marked with `#`.
3. Write the write-up in its first `text` row, in Markdown: the words before any `## ` heading are the first part's. A later part's words go under `## The plans` (the design) or `## The code`, in that order, and no other `## ` heading may appear.
4. Its photos are in its media record, `media.yaml` beside its page document, which the Site manager keeps (Media and tags, below); until it has one, its card shows the coming-soon picture.
5. `order` places it in the list. Run `mise run serve`, check `/lab/projects/<slug>`, then run `mise run check` and commit.

### Add a recipe

1. Add a folder `src/content/lab/recipes/<slug>/` with two files. `page.yaml` holds `title`, `date` (its year) and optionally `tags` beside them, and under `facts` its `course`, and optionally `group`, `video` and `gear`. `recipe.cook` holds the cooking facts between `---` lines at the top (`servings` is needed; `yield`, `prep time`, `cook time`, `cuisine`, `diet`, `source`, `swaps` and `weights` may follow), then the steps in Cooklang. `tags` and `diet` take labels from site.yaml's `recipes.tag` and `recipes.diet` lists.
2. `course` takes a `recipes.course` label and sets the group it's listed under on the Recipes page. The optional `group` takes a `recipes.group` label, such as `chicken` or `beef`, and lists it under that smaller heading within its course; the words for each label are beside it in site.yaml.
3. To use another recipe in the steps, write it as `@./<slug>{}`, with an amount if it needs one, such as `@./pico-de-gallo{1%cup}`. The page names it by that recipe's title and links to it, and a link to a recipe that doesn't exist stops the build. Write each ingredient once with its whole amount; later steps say "the rest of the butter".
4. Run `mise run serve`, check `/lab/recipes/<slug>`, then run `mise run check` and commit. The tests cook with their own sample recipes in `tests/fixtures/recipes/`, which never reach the site.

### Add a guide to a project

1. Add `guide.cook` to the project's folder, `src/content/lab/projects/<slug>/`: its steps in Cooklang, with no facts at the top. Mark each material with `@` and its amount (`@screws{24}`, or `@brackets{=4}` for an amount that never scales), each tool with `#` by its name on Toolkit (`#Ryobi drills{}`), each wait with `~` (`~{30%minutes}`), and each part with a line that starts with `=`. A blank line ends a step.
2. To show a photo with a step, add `steps` to its facts: the step's number, then the photo's number in its `media.yaml`, such as `3: 7`.
3. Its page shows a Guide only once the guide has materials and steps, with Build, which walks through it one step at a time in the dock. A tool Toolkit doesn't list, a guide without steps, or a step photo the guide or `media.yaml` doesn't have stops the build and names the file.
4. Run `mise run serve`, check `/lab/projects/<slug>`, then run `mise run check` and commit. The tests build with their own sample guide in `tests/fixtures/guides/`, which never reaches the site.

### Lay out a page

A page's `top`, `covers` and `body` say how it is laid out (the keys above). The model they're read into, and its checks, are in `packages/content/README.md`; a mistake stops the build and names the file and key, and so does a link in its words to a page the site doesn't have.

- `top`: `behind` (the cover fills the top, the default for albums and posts), `side` (the cover beside the title, the default for projects and recipes), `plain` (no cover), `film` (an album's film plays at the top) or `art` (the page's drawing, the default for pages of their own).
- `covers`: picture numbers from `media.yaml`. The first is the page's cover, its card's picture and its link preview; more cross-fade over it in turn.
- On an album, `section` rows pull pictures out of their days into a row of their own, labeled by the days they span, and the other rows add words, notes and places to the grid, `after` or `before` a picture, at a `time`, or at a section's `end`.
- Home is drawn from its rows in order: each `section` row and the one line and `cards` row under it, by hand (`- cards: [/lab/projects/queen-bed]`, or pages of their own as its doors) or every entry of a kind (`- cards: software`, with `where` and `limit`). A section's link comes from its title, unless the row gives an `id`.
- A list page opens with one `cards` row of its kind, with its `filters`; sections of words may follow it, each one line and a link.
- A plain page's body is its prose. About, Colophon, 404 and Link expired show their first section's title as their heading, and a page that draws parts of its own (About's links, Colophon's type and tools, the accessibility statement's facts) puts each under a section written with nothing under it, in order.
- A row a page can't show, such as cards on About, stops the build and names the file.

### Refresh the saved numbers

The site shows my GitHub stars and Google Scholar citations. A deploy fetches them, and every other build, or a deploy whose fetch fails, uses the numbers saved in the repository. CI can't reach Google Scholar, so citations always come from the saved numbers. Refresh them now and then:

1. In `src/site.config.ts`, set `metrics.citations` to the Cited by total on my Scholar profile, and `metrics.stars` to the stars across the public repositories listed under `src/content/professional/software/`.
2. In each paper's `page.yaml` under `src/content/professional/research/`, set `cites` in its facts to its count on the profile.
3. To see what a fetch would show, run `FETCH_METRICS=1 mise run serve` and read the numbers on Home. A fetch that fails prints `metrics: ... not fetched` and keeps the saved number.
4. Run `mise run check` and commit.
