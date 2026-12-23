// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Writes `apps/web/src/content/README.md`: where each kind of page lives, what a `page.yaml`
 * holds, each kind's own keys (`facts`), the body rows, the settings in `site.yaml`, held marks,
 * and media and tags. The keys come from the kind registry (`packages/content/src/kinds.ts`):
 * their names, whether they're required and their kind from Zod, and their meaning from the doc
 * comment above each one. `readme.ts` writes it with the README, so `repo:format` keeps it current
 * and `--check` fails when it's stale.
 *
 * @module
 */

import { readFileSync } from "node:fs";
import ts from "typescript";
import { z } from "zod";
import { DOCUMENT_SCHEMAS } from "../../../../apps/web/src/lib/content/files.ts";
import {
  addressOf,
  factKeys,
  type Kind,
  KINDS,
  labelsFrom,
} from "../../../../packages/content/src/kinds.ts";
import {
  PAGE_KEYS,
  ROW_KEYS,
  ROW_WORDS,
  type RowWord,
  SHARED_KEYS,
} from "../../../../packages/content/src/short.ts";
import type { Site } from "../../../../packages/content/src/site.ts";

/** The guide, relative to the repo. */
export const GUIDE = "apps/web/src/content/README.md";

/** Where the key comments are read from. */
export const KINDS_FILE = "packages/content/src/kinds.ts";

/** Where the site pictures' field comments are read from. */
export const SCHEMA_FILE = "apps/web/src/lib/content/schema.ts";

/** A JSON Schema node, as much of it as the guide reads. */
interface Node {
  readonly type?: string | readonly string[];
  readonly items?: Node;
  readonly properties?: Readonly<Record<string, Node>>;
  readonly required?: readonly string[];
  readonly anyOf?: readonly Node[];
  readonly oneOf?: readonly Node[];
  /** A field the schema refuses whatever its value (z.undefined): the guide leaves it out. */
  readonly not?: Node;
  readonly const?: unknown;
  readonly enum?: readonly unknown[];
  readonly format?: string;
  readonly pattern?: string;
  readonly additionalProperties?: Node | boolean;
  readonly "x-labels"?: string;
  /** What the value is, in words, where its pattern would only puzzle a reader. */
  readonly "x-takes"?: string;
}

/** What each key means: `owner.key` → its comment, where the owner is a variable or a kind. */
export interface FieldDocs {
  readonly byVariable: ReadonlyMap<string, string>;
  /** The doc comment above each schema variable itself. */
  readonly variables: ReadonlyMap<string, string>;
}

/** A doc comment on one line. */
const flat = (text: string): string => text.replace(/\s+/g, " ").trim();

/** The first sentence of a doc comment, on one line. */
const firstSentence = (text: string): string => {
  const line = flat(text);
  return /^.*?[.!?](?=\s|$)/.exec(line)?.[0] ?? line;
};

/** The JSDoc text above a node, joined. */
const commentOf = (node: ts.Node): string =>
  ts
    .getJSDocCommentsAndTags(node)
    .filter(ts.isJSDoc)
    .map((d) => ts.getTextOfJSDocComment(d.comment) ?? "")
    .join(" ")
    .trim();

/** A property's name, written plainly or in quotes (`"first ran"`). */
const nameOf = (name: ts.PropertyName): string | undefined =>
  ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined;

/**
 * The doc comment above each field in a schema's source, keyed by the variable it sits in.
 */
export const fieldDocs = (source: string, file = SCHEMA_FILE): FieldDocs => {
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const byVariable = new Map<string, string>();
  const variables = new Map<string, string>();
  const visit = (node: ts.Node, variable: string): void => {
    const inside =
      ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) ? node.name.text : variable;
    if (inside !== variable && ts.isVariableDeclaration(node)) {
      const comment = commentOf(node.parent.parent);
      if (comment) variables.set(inside, firstSentence(comment));
    }
    if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) {
      const comment = commentOf(node);
      const field = nameOf(node.name);
      if (comment && field) byVariable.set(`${inside}.${field}`, flat(comment));
    }
    ts.forEachChild(node, (child) => visit(child, inside));
  };
  visit(parsed, "");
  return { byVariable, variables };
};

/** The kind a registry call defines: `kind({ name: "talk", … })` or `own("toolkit", …)`. */
const kindCalled = (node: ts.Node): string | undefined => {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return undefined;
  const [first] = node.arguments;
  if (node.expression.text === "own" && first && ts.isStringLiteral(first)) return first.text;
  if (node.expression.text !== "kind" || !first || !ts.isObjectLiteralExpression(first))
    return undefined;
  const name = first.properties.find(
    (p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && nameOf(p.name) === "name",
  )?.initializer;
  return name && ts.isStringLiteral(name) ? name.text : undefined;
};

/**
 * The doc comment above each of a kind's keys in the registry's source, keyed `kind.key`: a
 * key's comment inside `kind({ name: "talk", … })` is `talk.<key>`'s.
 */
export const kindDocs = (source: string): FieldDocs => {
  const parsed = ts.createSourceFile(KINDS_FILE, source, ts.ScriptTarget.Latest, true);
  const byVariable = new Map<string, string>();
  const visit = (node: ts.Node, owner: string): void => {
    const inside = kindCalled(node) ?? owner;
    if (inside && ts.isPropertyAssignment(node)) {
      const comment = commentOf(node);
      const field = nameOf(node.name);
      if (comment && field) byVariable.set(`${inside}.${field}`, flat(comment));
    }
    ts.forEachChild(node, (child) => visit(child, inside));
  };
  visit(parsed, "");
  return { byVariable, variables: new Map() };
};

/**
 * What the keys mean, where the registry has no comment of its own: the shared keys, a page's
 * short form, and the facts more than one kind has. A comment in the registry wins.
 */
export const SHARED: Readonly<Record<string, string>> = {
  title: "Its title, as shown. The only key every page needs.",
  summary: "One line on it, under its title, on its card and in its link preview.",
  date: "When it was, or began: YYYY, YYYY-MM or YYYY-MM-DD.",
  until: "When it ended, for a span, written like date.",
  tags: "What it's about: its filters on the site.",
  draft: "Left out of every page while set.",
  pin: "Shown first, with a pin, in its list.",
  priority: "How large its card is in its list: 1 (the default), 2 or 3.",
  order: "Where it sits in its list; lists show entries in this order.",
  top: "How its page opens: `behind` (the cover fills the top), `film`, `side`, `plain` or `art` (the page's drawing). Each kind has its own default.",
  covers:
    "The pictures its top shows, by their numbers in its media.yaml. The first is its card's picture and its link preview; more cross-fade in turn.",
  facts: "Its kind's own keys (Facts by kind, below).",
  body: "Its page, top to bottom: one row per section, text, note, picture run, place, cards, gear list or Cooklang file (Body rows, below).",
  org: "The organization it was for: one of the `orgs` labels.",
  venue: "Where it was published or given.",
  stars: "Its GitHub stars, saved for builds that don't fetch them.",
  cites: "Its Google Scholar citations, saved.",
  kind: "What kind of entry it is.",
  role: "What I was on it.",
  lang: "Its main language.",
  status: "Where it stands, shown as a badge.",
  url: "Where it lives.",
  yt: "Its YouTube video's id.",
  img: "Its card's picture: a site picture in photos.yaml, such as site/avatar.",
  event: "The event's page.",
  type: "What kind of project it is.",
  gear: "The tools it uses, by their names on Toolkit.",
  build: "The part of a project that was built: its badge, materials, time, size, cost and a link.",
  design:
    "The part of a project that is a design: its badge, its plans (`soon`, an address or a file by number in media.yaml), its files and a link.",
  code: "The part of a project that is code: its badge and a link.",
  steps:
    "A photo for a guide step: the step's number, then the photo's number in media.yaml (`3: 7`).",
  course: "The course it's listed under on Recipes.",
  group: "A smaller heading within its course, such as chicken.",
  video: "Its video's id.",
  region: "The part of the world it's in.",
  place: "Where it was, as shown.",
  area: "The area within the place, as shown.",
  camera: "The camera it was shot on.",
  lenses: "The lenses used.",
  editor: "What it was edited in.",
  manyTrips: "Made over more than one trip.",
  section: "The blog section it's listed under.",
  sub: "The topic it's listed under.",
  read: "Minutes to read; 4 when it isn't given.",
  list: "The blog list it also shows in: `explainers` or `notes`.",
  key: "Its key, such as site/avatar: the picture is src/assets/photos/<name>.webp.",
  width: "Its width in pixels.",
  height: "Its height in pixels.",
  widths: "The widths it's stored at.",
  placeholder: "No file yet: its drawing is shown instead.",
};

/** What each kind's folders hold. */
export const KIND_WORDS: Readonly<Record<string, string>> = {
  home: "Home: its top and its sections of cards.",
  experience: "A job or a school, on the Professional page: a card only.",
  software: "An open-source project I lead or work on, on the Software page: a card only.",
  research: "A paper or patent, on the Research page: a card only.",
  talk: "A talk, on the Speaking page: a card only.",
  project: "A Lab project: a build, a design or code, or more than one of them.",
  recipe: "A recipe: its page and its Cooklang file.",
  experiment: "An experiment: what I wanted to know, what I tried and what happened.",
  album: "A photo album: one trip or place, its story, its photos and its film.",
  post: "A post the site hosts: its words are its body rows.",
  external:
    "A post published elsewhere, listed on the Blog page with a link to it: a folder like a hosted post's, with `source` in its facts and no body.",
};

/** What each kind of body row is. */
export const ROWS: Readonly<Record<RowWord, string>> = {
  section:
    "Starts a section, with its title as the row's words. On a page laid out by time it takes the pictures its rule matches (`from`, `to`, `places`, `who`, `what`, `scene`, `camera`, `kind`, `items`; every part given must match).",
  text: "Words, in Markdown. On an album, project or recipe the first text row is the page's intro, under its top.",
  note: "A note, in Markdown, set apart from the words.",
  media:
    "Pictures or films, by their numbers in media.yaml (`media: [3, 4]`), with an optional `caption`.",
  place:
    "A place on a map: `page`, `nearby`, a section, or places named by hand, with a `look` (`line`, `route-line`, `map-card`, `route-map` or `text-card`).",
  cards:
    "A run of other pages as cards: addresses picked by hand, each with its own line when it's worded differently from that page's summary, or a kind's name for every entry of it, narrowed by `where`, cut by `limit` and filtered by the `filters` groups named in site.yaml. `more` is a link under them, in Markdown.",
  gear: "A list of gear, by group, with a `summary` and what I used to have (`past`); `hidden` names gear kept off the page.",
  cook: "Where the Cooklang file beside page.yaml shows (`recipe` or `guide`); without a cook row it shows first.",
};

/** A cell's text, with pipes escaped. */
const cell = (text: string): string => text.replace(/\|/g, "\\|").replace(/\n/g, " ");

/** What kind of value a field takes, in words. */
export const kindOf = (node: Node): string => {
  if (node["x-labels"]) return `one of the ${node["x-labels"]} labels`;
  if (node["x-takes"]) return node["x-takes"];
  const options = node.anyOf ?? node.oneOf;
  // Objects told apart by their `type`, such as a page's blocks, are named by it.
  const types = options?.map((o) => o.properties?.["type"]?.const);
  if (types?.length && types.every((t) => typeof t === "string"))
    return `fields by \`type\`: ${types.map((t) => `\`${String(t)}\``).join(", ")}`;
  if (options) return [...new Set(options.map(kindOf))].join(" or ");
  if (node.const !== undefined) return `\`${String(node.const)}\``;
  if (node.enum) return node.enum.map((v) => `\`${String(v)}\``).join(", ");
  if (node.type === "array") return `a list of ${node.items ? kindOf(node.items) : "values"}`;
  if (node.type === "object") {
    const fields = Object.keys(node.properties ?? {});
    return fields.length ? `fields: ${fields.map((f) => `\`${f}\``).join(", ")}` : "named values";
  }
  if (node.format === "uri") return "an https address";
  if (node.pattern) return `text matching \`${node.pattern}\``;
  if (node.type === "integer") return "a whole number";
  if (node.type === "number") return "a number";
  if (node.type === "boolean") return "`true` or `false`";
  if (node.type === "string") return "text";
  if (node.type === "null") return "nothing (`null`)";
  return "any value";
};

/** A schema's JSON Schema: the shape a YAML file is written in. */
const jsonOf = (schema: z.ZodType): Node =>
  z.toJSONSchema(schema, {
    io: "input",
    unrepresentable: "any",
    override: (ctx) => {
      const zod = ctx.zodSchema as z.ZodType;
      // A field that must be left out, such as a hosted post's `until`, is marked so the guide skips it.
      if (zod instanceof z.ZodUndefined) ctx.jsonSchema.not = {};
      // A value tidied before it's checked (a year YAML reads as a number) is written as it's checked.
      if (zod instanceof z.ZodPipe && zod.in instanceof z.ZodTransform)
        Object.assign(ctx.jsonSchema, jsonOf(zod.out as z.ZodType));
    },
  }) as Node;

/** The fields of an object node, as table rows. */
export const fieldRows = (node: Node, docs: FieldDocs, variables: readonly string[]): string[] => {
  const required = new Set(node.required ?? []);
  return Object.entries(node.properties ?? {}).flatMap(([field, value]) => {
    if (value.not) return [];
    const doc =
      variables.map((v) => docs.byVariable.get(`${v}.${field}`)).find(Boolean) ??
      SHARED[field] ??
      "";
    return [
      `| \`${field}\` | ${required.has(field) ? "yes" : "no"} | ${cell(kindOf(value))} | ${cell(doc)} |`,
    ];
  });
};

/** One field table. */
const table = (rows: readonly string[]): string =>
  ["| Key | Required | Takes | What it is |", "|---|---|---|---|", ...rows].join("\n");

/** The record a schema describes: its item for a list, or itself. */
const recordOf = (node: Node): Node => (node.type === "array" && node.items ? node.items : node);

/** Where a kind's page document is, inside the content folder. */
const fileOf = (k: Kind): string =>
  `src/content/${k.folder ? `${k.folder.replace(/^blog\/posts\/<slug>/, "blog/posts/<yyyy-mm>-<slug>")}/` : ""}page.yaml`;

/** Where a kind's pages are on the site, or that it has none of its own. */
const shownAt = (k: Kind): string =>
  k.page
    ? // A hosted post's folder has its month in front of its slug, which its address leaves out.
      `\`${addressOf(k.folder.replace(/^blog\/posts\//, "blog/posts/0000-00-")) || "/"}\``
    : "its card, which opens as details";

/** The files a kind's folder holds beside page.yaml. */
const besides = (k: Kind): string =>
  [k.cook && `\`${k.cook}.cook\``, k.media && "`media.yaml`"].filter(Boolean).join(", ") ||
  "nothing else";

/** A kind with a folder per entry, rather than a page at one address. */
const isEntry = (k: Kind): boolean => k.folder.endsWith("<slug>");

/** A label list's values, each with the words pages show for it where it has its own. */
const listed = (values: readonly string[], words: Readonly<Record<string, string>>): string =>
  values.map((v) => (words[v] ? `${v} (${words[v]})` : v)).join(", ") || "none yet";

/** Step-by-step guides for the common changes, at the end of the guide. */
export const WALKTHROUGHS: readonly string[] = [
  "",
  "## Walkthroughs",
  "",
  "Each change goes live when it merges to `main`, with no release, as long as the released code builds it; `dev.markurtz.com` shows it too (DEVELOPING.md, How publishing works). The Site manager (tools/manage/README.md) makes each of these changes from the page itself; by hand they are:",
  "",
  "### Write a hosted post",
  "",
  "1. Copy `src/content/blog/posts/_example/` to `src/content/blog/posts/<yyyy-mm>-<slug>/`. A folder whose name starts with `_` is never built, and the post's address is `/blog/<slug>`.",
  "2. Fill in `page.yaml`: `title`, `summary` and `date` (its day), and under `facts` its `section` and `sub`, which take labels from site.yaml's `posts` lists.",
  "3. Write the post as its `body` rows: `text` rows in Markdown, a `section` row for each heading, and `media` rows for its pictures by their numbers in its `media.yaml` (`media: [3, 4]`, with a `caption`).",
  "4. Run `mise run serve`, read it on the Blog page, then run `mise run check` and commit.",
  "",
  "A post published elsewhere is a folder like a hosted post's, with no body and with `source` and `url` (or `archived: true`) in its facts.",
  "",
  "### Add a Lab project",
  "",
  "1. Add `src/content/lab/projects/<slug>/page.yaml`, with the keys under project above. `tags` take labels from site.yaml's `projects.tag` list.",
  "2. Give its facts a `build:`, `design:` or `code:`, or more than one: each is a part of the project, even as `{}`. A part's `status` takes a `projects.badge` label; a build also takes `materials`, `time`, `dims` and `cost`, and a design `plans` and `files`. The tools a build uses come from its guide (`guide.cook`), where each is marked with `#`.",
  "3. Write the write-up in its first `text` row, in Markdown: the words before any `## ` heading are the first part's. A later part's words go under `## The plans` (the design) or `## The code`, in that order, and no other `## ` heading may appear.",
  "4. Its photos are in its media record, `media.yaml` beside its page document, which the Site manager keeps (Media and tags, below); until it has one, its card shows the coming-soon picture.",
  "5. `order` places it in the list. Run `mise run serve`, check `/lab/projects/<slug>`, then run `mise run check` and commit.",
  "",
  "### Add a recipe",
  "",
  "1. Add a folder `src/content/lab/recipes/<slug>/` with two files. `page.yaml` holds `title`, `date` (its year), and under `facts` its `course`, and optionally `group`, `tags`, `video` and `gear`. `recipe.cook` holds the cooking facts between `---` lines at the top (`servings` is needed; `yield`, `prep time`, `cook time`, `cuisine`, `diet`, `source`, `swaps` and `weights` may follow), then the steps in Cooklang. `tags` and `diet` take labels from site.yaml's `recipes.tag` and `recipes.diet` lists.",
  "2. `course` takes a `recipes.course` label and sets the group it's listed under on the Recipes page. The optional `group` takes a `recipes.group` label, such as `chicken` or `beef`, and lists it under that smaller heading within its course; the words for each label are beside it in site.yaml.",
  "3. To use another recipe in the steps, write it as `@./<slug>{}`, with an amount if it needs one, such as `@./pico-de-gallo{1%cup}`. The page names it by that recipe's title and links to it, and a link to a recipe that doesn't exist stops the build. Write each ingredient once with its whole amount; later steps say \"the rest of the butter\".",
  "4. Run `mise run serve`, check `/lab/recipes/<slug>`, then run `mise run check` and commit. The tests cook with their own sample recipes in `tests/fixtures/recipes/`, which never reach the site.",
  "",
  "### Add a guide to a project",
  "",
  "1. Add `guide.cook` to the project's folder, `src/content/lab/projects/<slug>/`: its steps in Cooklang, with no facts at the top. Mark each material with `@` and its amount (`@screws{24}`, or `@brackets{=4}` for an amount that never scales), each tool with `#` by its name on Toolkit (`#Ryobi drills{}`), each wait with `~` (`~{30%minutes}`), and each part with a line that starts with `=`. A blank line ends a step.",
  "2. To show a photo with a step, add `steps` to its facts: the step's number, then the photo's number in its `media.yaml`, such as `3: 7`.",
  "3. Its page shows a Guide only once the guide has materials and steps, with Build, which walks through it one step at a time in the dock. A tool Toolkit doesn't list, a guide without steps, or a step photo the guide or `media.yaml` doesn't have stops the build and names the file.",
  "4. Run `mise run serve`, check `/lab/projects/<slug>`, then run `mise run check` and commit. The tests build with their own sample guide in `tests/fixtures/guides/`, which never reaches the site.",
  "",
  "### Lay out a page",
  "",
  "A page's `top`, `covers` and `body` say how it is laid out (the keys above). The model they're read into, and its checks, are in `packages/content/README.md`; a mistake stops the build and names the file and key, and so does a link in its words to a page the site doesn't have.",
  "",
  "- `top`: `behind` (the cover fills the top, the default for albums and posts), `side` (the cover beside the title, the default for projects and recipes), `plain` (no cover), `film` (an album's film plays at the top) or `art` (the page's drawing, the default for pages of their own).",
  "- `covers`: picture numbers from `media.yaml`. The first is the page's cover, its card's picture and its link preview; more cross-fade over it in turn.",
  "- On an album, `section` rows pull pictures out of their days into a row of their own, labeled by the days they span, and the other rows add words, notes and places to the grid, `after` or `before` a picture, at a `time`, or at a section's `end`.",
  "- Home is drawn from its rows in order: each `section` row and the one line and `cards` row under it, by hand (`- cards: [/lab/projects/queen-bed]`, or pages of their own as its doors) or every entry of a kind (`- cards: software`, with `where` and `limit`). A section's link comes from its title, unless the row gives an `id`.",
  "- A list page opens with one `cards` row of its kind, with its `filters`; sections of words may follow it, each one line and a link.",
  "- A plain page's body is its prose. About, Colophon, 404 and Link expired show their first section's title as their heading, and a page that draws parts of its own (About's links, Colophon's type and tools, the accessibility statement's facts) puts each under a section written with nothing under it, in order.",
  "- A row a page can't show, such as cards on About, stops the build and names the file.",
  "",
  "### Refresh the saved numbers",
  "",
  "The site shows my GitHub stars and Google Scholar citations. A deploy fetches them, and every other build, or a deploy whose fetch fails, uses the numbers saved in the repository. CI can't reach Google Scholar, so citations always come from the saved numbers. Refresh them now and then:",
  "",
  "1. In `src/site.config.ts`, set `metrics.citations` to the Cited by total on my Scholar profile, and `metrics.stars` to the stars across the public repositories listed under `src/content/professional/software/`.",
  "2. In each paper's `page.yaml` under `src/content/professional/research/`, set `cites` in its facts to its count on the profile.",
  "3. To see what a fetch would show, run `FETCH_METRICS=1 mise run serve` and read the numbers on Home. A fetch that fails prints `metrics: ... not fetched` and keeps the saved number.",
  "4. Run `mise run check` and commit.",
];

/**
 * The guide's Markdown.
 *
 * @param kinds The kind registry's source text, for the key comments.
 * @param schema The site schema's source text, for the site pictures' field comments.
 * @param site The settings in `site.yaml`.
 */
export const contentGuide = (kinds: string, schema: string, site: Site): string => {
  const docs = kindDocs(kinds);
  const label = labelsFrom(site);
  const out: string[] = [
    "<!-- Generated by .mise/tasks/repo/lib/readme.ts from packages/content/src/kinds.ts and src/content/site.yaml. Edit those, then run `mise run format`. -->",
    "",
    "# Content",
    "",
    "Every word, entry and photo the site shows lives here. Each page is a folder holding a `page.yaml`, and the folder is its address: `professional/software/guidellm/page.yaml` is the entry at /professional/software/guidellm, and `about/page.yaml` is /about. The build reads each one, checks it against its kind, and stops on any problem, naming the file and key. Adding a page needs no code: add a folder and run `mise run check`.",
    "",
    "## Folders",
    "",
    "| Where | Shown at | Beside page.yaml | What it holds |",
    "|---|---|---|---|",
    ...KINDS.filter((k) => isEntry(k) || k.name === "home").map(
      (k) =>
        `| \`${fileOf(k)}\` | ${shownAt(k)} | ${besides(k)} | ${cell(KIND_WORDS[k.name] ?? "")} |`,
    ),
    "| `src/content/site.yaml` | | | The settings pages share: the labels, each list page's filter groups and the recipe weights (Settings, below). |",
    "| `src/content/photos.yaml` | | | The site's own pictures kept in the repo, such as the avatar: each one's size, alt text and license (photos.yaml, below). |",
    "",
    "A hosted post's folder keeps the month it ran in front of its slug, and the site leaves the month out of its address. A post published elsewhere sits beside them, told apart by the `source` in its facts.",
    "",
    "The site's other pages have a folder of their own each, with nothing beside `page.yaml`: " +
      KINDS.filter((k) => !isEntry(k) && k.name !== "home")
        .map((k) => `\`${k.folder}\``)
        .join(", ") +
      ".",
    "",
    "## Held facts",
    "",
    "A fact that isn't settled yet is marked, never guessed silently. Preview builds show the marks, and markurtz.com never does: content with one waits instead of going live (`node .github/scripts/release.mjs held --content` lists them), and a release stops while any is left in code (`node .github/scripts/release.mjs held`).",
    "",
    "| Mark | Means | Shown as |",
    "|---|---|---|",
    "| `⟦text⟧` | a guess: the words are shown, to be confirmed | the words, underlined in amber |",
    "| `[confirm what]` | a missing fact | a small amber tag |",
    "",
    "## The page document",
    "",
    "Every `page.yaml` takes these keys, in this order. A kind may narrow one (a post's `date` is a day) or need one (a software entry's `summary`); its own keys go under `facts`.",
    "",
    "| Key | What it is |",
    "|---|---|",
    ...[...SHARED_KEYS, ...PAGE_KEYS].map((key) => `| \`${key}\` | ${cell(SHARED[key] ?? "")} |`),
    "",
    "## Body rows",
    "",
    "`body` is one list, top to bottom. Each row starts with the word that says what it is, and the row's words or its list follow that word: `- text: Some words.`, `- section: On the water`, `- cards: software`. Every row but a section's may also take an `id`, a `width` (1 to 3, 3 by default) and where it sits on a page laid out by time: `after` or `before` a picture, at a `time`, or at its section's `end`.",
    "",
    "| Row | Its other keys | What it is |",
    "|---|---|---|",
    ...ROW_WORDS.map((word) => {
      const extra = ROW_KEYS[word].filter(
        (key) => !["id", "width", "after", "before", "time", "end"].includes(key),
      );
      return `| \`${word}\` | ${extra.map((key) => `\`${key}\``).join(", ") || "none"} | ${cell(ROWS[word])} |`;
    }),
    "",
    "## Facts by kind",
    "",
    "Each kind's own keys, written under `facts`. A shared key a kind narrows is listed with them, and is still written at the top of the file.",
  ];
  for (const k of KINDS.filter((kind) => isEntry(kind) || factKeys(kind, label).length)) {
    const node = jsonOf(z.object(k.facts(label)));
    const rows = fieldRows(node, docs, [k.name]);
    out.push("", `### ${k.name}`, "", rows.length ? table(rows) : "No keys of its own.");
  }
  const photos = jsonOf(DOCUMENT_SCHEMAS.photos);
  const photoDocs = fieldDocs(schema);
  out.push(
    "",
    "### photos.yaml",
    "",
    "Each of `images`:",
    "",
    table(fieldRows(recordOf(photos.properties?.["images"] ?? {}), photoDocs, ["photosSchema"])),
  );
  out.push(
    "",
    "## Settings",
    "",
    "`site.yaml` holds the settings pages share.",
    "",
    "### Labels",
    "",
    "A key that takes a label must use one from `labels`. Add a label there first; any other value fails the build. A list written as `value: words` gives the words pages show for each value.",
    "",
    "| List | Labels |",
    "|---|---|",
    ...[...site.labels].map(
      ([path, list]) => `| \`${path}\` | ${cell(listed(list.values, list.words))} |`,
    ),
    "",
    "### Filters",
    "",
    "Each list page's filter groups, by the kind it lists: the group's name in the page's address, its heading in the Filters panel, and the values it offers in order with the words each shows. A group with no values offers what the entries give themselves. A list page's `cards` row names the groups it shows.",
    "",
    "A filter value is often a label, but its words are written only here, never in `labels` as well, so the two lists can't disagree. Renaming or merging a label (in the Site manager's Settings, or by hand) must update the filter values that use it in the same change.",
    "",
    "| Kind | Group | Heading | Values |",
    "|---|---|---|---|",
    ...[...site.filters].flatMap(([kind, groups]) =>
      [...groups].map(
        ([param, g]) =>
          `| \`${kind}\` | \`${param}\` | ${cell(g.name)} | ${cell(g.values.values.length ? listed(g.values.values, g.values.words) : "from the entries")} |`,
      ),
    ),
    "",
    "### Weights",
    "",
    "`weights` gives the grams in one US cup of an ingredient, for the metric switch on recipe pages. A recipe can give its own in its Cooklang facts, which wins.",
  );
  out.push(
    "",
    "## Media and tags",
    "",
    "Each page with photos, films or files has a media record beside its page document, `media.yaml`, such as `studio/albums/antarctica/media.yaml`. It lists the page's files by number, which is also their folder on the media host (`studio/albums/antarctica/01`), with each one's sizes, facts, alt text and tags, and every run that changed it. Pages use the files by number: a picture in a `media` row or `covers`, a paper's PDF in its `links`. The Site manager keeps the records (tools/manage/README.md); edit one by hand only to fix a typo. A file's tags come from site.yaml's `media` lists. The site's own pictures, such as the avatar, are in `photos.yaml`. DEVELOPING.md has the steps.",
    ...WALKTHROUGHS,
    "",
  );
  return out.join("\n");
};

/** The guide for the repo's own registry, schema and settings. */
export const repoGuide = (site: Site, root = "."): string =>
  contentGuide(
    readFileSync(`${root}/${KINDS_FILE}`, "utf8"),
    readFileSync(`${root}/${SCHEMA_FILE}`, "utf8"),
    site,
  );
