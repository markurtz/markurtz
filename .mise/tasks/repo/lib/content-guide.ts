// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Writes `apps/web/src/content/README.md`: each content folder and its fields, the checked
 * lists from `labels.yaml`, held marks, and media and tags. The fields come from the content
 * schema (`apps/web/src/lib/content/schema.ts`): their names, whether they're required and their kind from
 * Zod, and their meaning from the doc comment above each one. `readme.ts` writes it with the
 * README, so `repo:format` keeps it current and `--check` fails when it's stale.
 *
 * @module
 */

import { readFileSync } from "node:fs";
import ts from "typescript";
import { z } from "zod";
import { DOCUMENT_SCHEMAS } from "../../../../apps/web/src/lib/content/files.ts";
import {
  DOCUMENTS,
  type Labels,
  pageSchema,
  RECORDS,
  schemasFor,
} from "../../../../apps/web/src/lib/content/schema.ts";

/** The guide, relative to the repo. */
export const GUIDE = "apps/web/src/content/README.md";

/** Where the field comments are read from. */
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
}

/** What each schema variable's fields mean: `variable.field` → its comment. */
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

/**
 * The doc comment above each field in the schema's source, keyed by the variable it sits in.
 */
export const fieldDocs = (source: string): FieldDocs => {
  const file = ts.createSourceFile(SCHEMA_FILE, source, ts.ScriptTarget.Latest, true);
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
      if (comment && ts.isIdentifier(node.name)) {
        const field = node.name.text;
        const doc = flat(comment);
        byVariable.set(`${inside}.${field}`, doc);
      }
    }
    ts.forEachChild(node, (child) => visit(child, inside));
  };
  visit(file, "");
  return { byVariable, variables };
};

/**
 * The schema variable behind each record collection, from the `return { … }` in `schemasFor`:
 * `roles: role` maps roles to role, and `software` to itself.
 */
export const collectionVariables = (source: string): ReadonlyMap<string, string> => {
  const file = ts.createSourceFile(SCHEMA_FILE, source, ts.ScriptTarget.Latest, true);
  const map = new Map<string, string>();
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) || ts.isArrowFunction(node)) {
      const parent = node.parent;
      if (
        ts.isVariableDeclaration(parent) &&
        ts.isIdentifier(parent.name) &&
        parent.name.text === "schemasFor"
      )
        node.forEachChild(function find(n: ts.Node): void {
          if (ts.isReturnStatement(n) && n.expression && ts.isObjectLiteralExpression(n.expression))
            for (const p of n.expression.properties) {
              if (ts.isShorthandPropertyAssignment(p)) map.set(p.name.text, p.name.text);
              else if (
                ts.isPropertyAssignment(p) &&
                ts.isIdentifier(p.name) &&
                ts.isIdentifier(p.initializer)
              )
                map.set(p.name.text, p.initializer.text);
            }
          else n.forEachChild(find);
        });
    }
    node.forEachChild(visit);
  };
  visit(file);
  return map;
};

/**
 * What the fields every kind of record shares mean, where the schema has no comment of its own.
 * A field with a comment in the schema uses that instead.
 */
export const SHARED: Readonly<Record<string, string>> = {
  order: "Where the record sits in its list; pages show records in this order.",
  id: "The record's id, which other records and page picks use to point at it.",
  slug: "The last part of the record's address on the site.",
  title: "Its title, as shown.",
  name: "Its name, as shown.",
  desc: "One or two lines on what it is, shown on its card.",
  year: "The year, 1990 to 2100.",
  when: "The dates, as shown, such as 2019–2023.",
  org: "The organization it was for.",
  pin: "Shown first, with a pin, on its page.",
  featured: "Shown first, with a pin, on its page.",
  tags: "What it's about: its filters on the site.",
  img: "Its picture's key: a site picture in photos.yaml, such as site/avatar.",
  yt: "Its YouTube video's id.",
  url: "Where it lives.",
  excerpt: "A short summary shown in lists.",
  read: "Minutes to read; 4 when it isn't given.",
  date: "When it was, or began: YYYY, YYYY-MM or YYYY-MM-DD; a post's is the day it was published.",
  until: "When it ended, for a span, written like date.",
  summary: "One line on it, under its title and in its card.",
  priority: "How large its card is in its list: 1 (the default), 2 or 3.",
  draft: "Left out of every page while set.",
  top: "Its page's top: `layout` (behind, film, side or plain) and `covers`, the pictures shown first, by number or id.",
  intro: "Words under its page's top, in Markdown.",
  flow: "How its page runs: `time` (the default; sections gather pictures by their rules) or `written` (in the order written).",
  sections:
    "Its page's sections: each an `id`, optional `title` and `text`, and on a time page a `rule`.",
  blocks:
    "Text, notes, places and pictures placed on its page, each with `at` and `width` (packages/page-format/README.md).",
  section: "The blog section it's listed under.",
  sub: "The sub-section it's listed under.",
  lang: "Its language.",
  kind: "What kind of record it is.",
  status: "Where it stands, shown as a badge.",
  key: "Its key, such as site/avatar: the picture is src/assets/photos/<name>.webp.",
  width: "Its width in pixels.",
  height: "Its height in pixels.",
  widths: "The widths it's stored at on the media host.",
  placeholder: "No file yet: the placeholder image is shown instead.",
  titles: "Each title held there, newest first.",
  venue: "Where it was published or given.",
  updated: "When it was last checked, as shown.",
};

/**
 * What each record folder holds, where the schema has no comment above the record's variable.
 * A comment in the schema wins, so the two can't disagree for long.
 */
export const FOLDERS: Readonly<Record<(typeof RECORDS)[number], string>> = {
  roles: "A job: the organization, my titles there and what I did, on the Professional timeline.",
  education: "A school: the degrees or programs, on the Professional page.",
  software: "An open-source project I lead or work on, on the Software page.",
  research: "A paper or patent, on the Research page.",
  talks: "A talk, on the Speaking page.",
  projects: "A Lab project: a build, a design or code, or more than one of them.",
  studio: "A photo album: one trip or place, its story, its photos and its film.",
  posts: "A post published elsewhere, listed on the Blog page with a link to the original.",
};

/** Where a record folder is, where it isn't `src/content/<name>/`. */
export const PATHS: Readonly<Partial<Record<(typeof RECORDS)[number], string>>> = {
  projects: "src/content/lab/projects/<slug>/page.yaml",
  studio: "src/content/studio/albums/<slug>/page.yaml",
};

/** How a record folder's files are written, where it isn't one YAML file per record. */
export const FORMS: Readonly<Partial<Record<(typeof RECORDS)[number], string>>> = {
  projects: "One folder per project: its page document, its write-up in `intro`.",
  studio: "One folder per album: its page document.",
};

/** Step-by-step guides for the common changes, at the end of the guide. */
export const WALKTHROUGHS: readonly string[] = [
  "",
  "## Walkthroughs",
  "",
  "Each change goes live when it merges to `main`, with no release, as long as the released code builds it; `dev.markurtz.com` shows it too (DEVELOPING.md, How publishing works).",
  "",
  "### Write a hosted post",
  "",
  "1. Copy `src/content/blog/posts/_example/` to `src/content/blog/posts/<yyyy-mm>-<slug>/`. A folder whose name starts with `_` is never built, and the post's address is `/blog/<slug>/`.",
  "2. Fill in `page.yaml`: the fields are under Hosted posts above, and `section` and `sub` take labels from `labels.yaml`'s `posts` lists.",
  "3. Write the post in `body.md`, in Markdown. Each `##` heading starts a section. A line that is only a picture of the post's own photos or films, by their numbers in its `media.yaml` (`![A line under them](3, 4)`), shows them as a figure; until the Site manager has them, a picture can sit beside the post in its folder (`![Its words](./chart.png)`).",
  "4. Run `mise run serve`, read it on the Blog page, then run `mise run check` and commit.",
  "",
  "A post published elsewhere is one file instead, `src/content/posts/<yyyy-mm>-<slug>.yaml`, with the fields under posts above.",
  "",
  "### Add a Lab project",
  "",
  "1. Add `src/content/lab/projects/<slug>/page.yaml`, with the fields under projects above. `tags` take labels from `labels.yaml`'s `projects.tag` list.",
  "2. Give it a `build:`, `design:` or `code:` block, or more than one: each is a part of the project, even as `{}`. A block's `status` takes a `projects.badge` label; a build also takes `materials`, `time`, `dims` and `cost`, and a design `plans` and `files`. The tools a build uses come from its guide (`guide.cook`), where each is marked with `#`.",
  "3. Write the write-up in `intro`, in Markdown: the text before any `## ` heading is the first part's words. A later part's words go under `## The plans` (the design) or `## The code`, in that order, and no other `## ` heading may appear.",
  "4. Its photos are in its media record, `media.yaml` beside its page document, which the Site manager keeps (Media and tags, below); until it has one, its card shows the coming-soon picture.",
  "5. `order` places it in the list. Run `mise run serve`, check `/lab/projects/<slug>/`, then run `mise run check` and commit.",
  "",
  "### Add a recipe",
  "",
  "1. Add a folder `src/content/lab/recipes/<slug>/` with two files. `page.yaml` holds `title`, `date` (its year), `course`, and optionally `group`, `tags`, `priority`, `video`, `gear` and its page's layout. `recipe.cook` holds the cooking facts between `---` lines at the top (`servings` is needed; `yield`, `prep time`, `cook time`, `cuisine`, `diet`, `source`, `swaps` and `weights` may follow), then the steps in Cooklang. Both are checked in `src/lib/content/recipes.ts`; `tags` and `diet` take labels from `labels.yaml`'s `recipes.tag` and `recipes.diet` lists.",
  "2. `course` takes a `recipes.course` label and sets the group it's listed under on the Recipes page. The optional `group` takes a `recipes.group` label, such as `chicken` or `beef`, and lists it under that smaller heading within its course; the page's words for each label are in `src/content/pages/en/recipes.md`.",
  "3. To use another recipe in the steps, write it as `@./<slug>{}`, with an amount if it needs one, such as `@./pico-de-gallo{1%cup}`. The page names it by that recipe's title and links to it, and a link to a recipe that doesn't exist stops the build. Write each ingredient once with its whole amount; later steps say \"the rest of the butter\".",
  "4. Run `mise run serve`, check `/lab/recipes/<slug>/`, then run `mise run check` and commit. The tests cook with their own sample recipes in `tests/fixtures/recipes/`, which never reach the site.",
  "",
  "### Add a guide to a project",
  "",
  "1. Add `guide.cook` to the project's folder, `src/content/lab/projects/<slug>/`: its steps in Cooklang, with no facts at the top. Mark each material with `@` and its amount (`@screws{24}`, or `@brackets{=4}` for an amount that never scales), each tool with `#` by its name in `toolkit.yaml` (`#Ryobi drills{}`), each wait with `~` (`~{30%minutes}`), and each part with a line that starts with `=`. A blank line ends a step.",
  "2. To show a photo with a step, add `steps` to its `page.yaml`: the step's number, then the photo's number in its `media.yaml`, such as `3: 7`.",
  "3. Its page shows a Guide only once the guide has materials and steps, with Build, which walks through it one step at a time in the dock. A tool Toolkit doesn't list, a guide without steps, or a step photo the guide or `media.yaml` doesn't have stops the build and names the file.",
  "4. Run `mise run serve`, check `/lab/projects/<slug>/`, then run `mise run check` and commit. The tests build with their own sample guide in `tests/fixtures/guides/`, which never reaches the site.",
  "",
  "### Lay out a page",
  "",
  "An album's, project's, recipe's or hosted post's `page.yaml` also says how its page is laid out: `top`, `intro`, `flow`, `sections` and `blocks` (the fields above). The keys and their checks are in `packages/page-format/README.md`; a mistake stops the build and names the file and key, and so does a link in its words to a page the site doesn't have.",
  "",
  "- `top.layout`: `behind` (the cover fills the top, the default for albums, recipes and posts), `side` (the cover beside the title, the default for projects), `plain` (no cover) or `film` (an album's film plays at the top, its default when it has one).",
  "- `top.covers`: picture numbers from `media.yaml`. The first is the page's cover, its card's picture and its link preview; more cross-fade over it in turn.",
  "- On an album, `sections` pull pictures out of their days into a row of their own, labeled by the days they span, and `blocks` add words, notes and places (a line, a route line, a map card, a route map or a text card) to the grid.",
  "- On a project, once `media.yaml` has pictures or films beyond its top's, they show on a timeline in its Story tab, with search, Filter and Sort when there are 24 or more.",
  "",
  "### Refresh the saved numbers",
  "",
  "The site shows my GitHub stars and Google Scholar citations. A deploy fetches them, and every other build, or a deploy whose fetch fails, uses the numbers saved in the repository. CI can't reach Google Scholar, so citations always come from the saved numbers. Refresh them now and then:",
  "",
  "1. In `src/site.config.ts`, set `metrics.citations` to the Cited by total on my Scholar profile, and `metrics.stars` to the stars across the public repositories listed under `src/content/software/`.",
  "2. In each paper's file in `src/content/research/`, set `cites` to its count on the profile.",
  "3. To see what a fetch would show, run `FETCH_METRICS=1 mise run serve` and read the numbers on Home. A fetch that fails prints `metrics: ... not fetched` and keeps the saved number.",
  "4. Run `mise run check` and commit.",
];

/** A cell's text, with pipes escaped. */
const cell = (text: string): string => text.replace(/\|/g, "\\|").replace(/\n/g, " ");

/** What kind of value a field takes, in words. */
export const kindOf = (node: Node): string => {
  if (node["x-labels"]) return `one of the ${node["x-labels"]} labels`;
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
    // A field that must be left out, such as a hosted post's `until`, is marked so the guide skips it.
    override: (ctx) => {
      if (ctx.zodSchema instanceof z.ZodUndefined) ctx.jsonSchema.not = {};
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
  ["| Field | Required | Takes | What it is |", "|---|---|---|---|", ...rows].join("\n");

/** The record a schema describes: its item for a list, or itself. */
const recordOf = (node: Node): Node => (node.type === "array" && node.items ? node.items : node);

/**
 * The guide's Markdown.
 *
 * @param source The schema's source text, for the field comments.
 * @param labels The checked lists in `labels.yaml`.
 */
export const contentGuide = (source: string, labels: Labels): string => {
  const docs = fieldDocs(source);
  const variables = collectionVariables(source);
  const schemas = schemasFor(labels);
  const out: string[] = [
    "<!-- Generated by .mise/tasks/repo/lib/readme.ts from src/lib/content/schema.ts and src/content/labels.yaml. Edit those, then run `mise run format`. -->",
    "",
    "# Content",
    "",
    "Every word, record and photo the site shows lives here, in YAML and Markdown. The build reads it, checks each file against the content schema, and stops on any problem, naming the file and field. Adding a record needs no code: add a file and run `mise run check`.",
    "",
    "## Folders",
    "",
    "| Where | What it holds |",
    "|---|---|",
    ...RECORDS.map(
      (name) =>
        `| \`${PATHS[name] ?? `src/content/${name}/`}\` | ${FORMS[name] ?? "One YAML file per record."} ${cell(docs.variables.get(variables.get(name) ?? name) ?? FOLDERS[name])} |`,
    ),
    "| `src/content/blog/posts/<folder>/` | A post the site hosts: its page document (`page.yaml`) and its words in Markdown (`body.md`). |",
    "| `src/content/lab/recipes/<slug>/` | A recipe: its page document (`page.yaml`) and its Cooklang file (`recipe.cook`: its cooking facts between `---` lines, then its steps; Add a recipe, below). |",
    "| `src/content/<page path>/media.yaml` | An item's media record, beside its page document: its numbered photos, films and files, and its history (Media and tags, below). |",
    ...DOCUMENTS.map(
      (name) =>
        `| \`src/content/${name}.yaml\` | ${cell(docs.variables.get(`${name}Schema`) ?? "")} |`,
    ),
    "| `src/content/pages/<lang>/<page>.md` | Each page's words: front matter for its head and short copy, the body for its prose. |",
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
    "## Records",
  ];
  for (const name of RECORDS) {
    const variable = variables.get(name) ?? name;
    out.push(
      "",
      `### ${name}`,
      "",
      table(fieldRows(recordOf(jsonOf(schemas[name])), docs, [variable])),
    );
  }
  out.push(
    "",
    "### Hosted posts",
    "",
    "The page document of `src/content/blog/posts/<folder>/page.yaml`.",
    "",
    table(fieldRows(jsonOf(schemas.hosted), docs, [variables.get("hosted") ?? "hosted"])),
  );
  out.push("", "## Single files");
  for (const name of DOCUMENTS) {
    if (name === "labels") continue;
    const node = jsonOf(DOCUMENT_SCHEMAS[name]);
    out.push("", `### ${name}.yaml`, "", table(fieldRows(node, docs, [`${name}Schema`])));
    for (const [field, value] of Object.entries(node.properties ?? {})) {
      const item = recordOf(value);
      if (value.type === "array" && item.type === "object")
        out.push("", `Each of \`${field}\`:`, "", table(fieldRows(item, docs, [`${name}Schema`])));
    }
  }
  out.push("", "### Page files", "", table(fieldRows(jsonOf(pageSchema), docs, ["pageSchema"])));
  out.push(
    "",
    "## Checked lists",
    "",
    "Fields that take a label must use one from `labels.yaml`. Add a label there first; any other value fails the build.",
    "",
    "| List | Labels |",
    "|---|---|",
  );
  const lists = (value: unknown, at: string): string[] =>
    Array.isArray(value)
      ? [`| \`${at}\` | ${cell(value.map(String).join(", ") || "none yet")} |`]
      : Object.entries(value as Record<string, unknown>).flatMap(([k, v]) =>
          lists(v, at ? `${at}.${k}` : k),
        );
  out.push(...lists(labels, ""));
  out.push(
    "",
    "## Media and tags",
    "",
    "Each album, project, recipe, talk, paper or hosted post with photos, films or files has a media record at `src/content/<page path>/media.yaml`, such as `studio/albums/antarctica/media.yaml`. It lists the item's files by number, which is also their folder on the media host (`studio/albums/antarctica/01`), with each one's sizes, facts, alt text and tags, and every run that changed it. The Site manager keeps the records (tools/manage/README.md); edit one by hand only to fix a typo. A file's tags come from `labels.yaml`'s `media` lists. The site's own pictures, such as the avatar, are in `photos.yaml`. DEVELOPING.md has the steps.",
    ...WALKTHROUGHS,
    "",
  );
  return out.join("\n");
};

/** The guide for the repo's own schema and labels. */
export const repoGuide = (labels: Labels, root = "."): string =>
  contentGuide(readFileSync(`${root}/${SCHEMA_FILE}`, "utf8"), labels);
