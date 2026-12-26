// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Writes the tables of `apps/web/src/content/README.md`, the guide to the site's content: where
 * each kind of page lives, the keys of a `page.yaml`, the body rows, each kind's own keys
 * (`facts`), and the labels and filters in `site.yaml`. The guide's words are written in the
 * guide itself, around the tables, which sit between `guide:` markers. The keys come from the
 * kind registry (`packages/content/src/kinds.ts`): their names, whether they're required and
 * their kind from Zod, and their meaning from the doc comment above each one. `readme.ts` writes
 * them with the README's blocks, so `repo:format` keeps them current and `--check` fails when
 * one is stale.
 *
 * @module
 */

import { readFileSync } from "node:fs";
import ts from "typescript";
import { z } from "zod";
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
import { escaped, fill } from "./readmes.ts";
import type { Site } from "../../../../packages/content/src/site.ts";

/** The guide, relative to the repo. */
export const GUIDE = "apps/web/src/content/README.md";

/** Where the key comments are read from. */
const KINDS_FILE = "packages/content/src/kinds.ts";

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

/** What each key means: `kind.key` → its comment. */
interface FieldDocs {
  readonly byVariable: ReadonlyMap<string, string>;
}

/** A doc comment on one line. */
const flat = (text: string): string => text.replace(/\s+/g, " ").trim();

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
const kindDocs = (source: string): FieldDocs => {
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
  return { byVariable };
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
  top: "How its page opens: `behind` (the cover fills the top), `film`, `side` or `plain`. Each kind has its own default; Home and the site's own pages open with their drawing, which is theirs alone and not written.",
  covers:
    "The pictures its top shows, by their numbers in its media.yaml. The first is its card's picture and its link preview; more cross-fade in turn.",
  facts: "Its kind's own keys (Facts by kind, below).",
  rest: "`hidden` leaves Everything else off the page: the pictures no section took. Written after body.",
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
  img: "Its card's picture, by its key, such as home/01 for one of Home's.",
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
    "Starts a section, with its title as the row's words. On a page laid out by time it takes the pictures its rule matches (`from`, `to`, `places`, `who`, `what`, `scene`, `camera`, `kind`; every part given must match), and `items` picks pictures by hand on top of them. A picture goes to the first section that takes it. On a written page it takes only `items`. Its `look` lays its pictures out: `grid` (the default), `row`, `wide` or `map`.",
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
const cell = (text: string): string => escaped(text).replace(/\n/g, " ");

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
      const zod = ctx.zodSchema as unknown as z.ZodType;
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

/** A block that sits on lines of its own, with a blank line each side of it. */
const apart = (lines: readonly string[]): string => `\n${lines.join("\n")}\n`;

/**
 * The parts of the guide written from the registry and the settings, by block name. The words
 * around them are written in the guide itself.
 *
 * @param kinds The kind registry's source text, for the key comments.
 * @param site The settings in `site.yaml`.
 */
const guideBlocks = (kinds: string, site: Site): Record<string, string> => {
  const docs = kindDocs(kinds);
  const label = labelsFrom(site);
  return {
    folders: apart([
      "| Where | Shown at | Beside page.yaml | What it holds |",
      "|---|---|---|---|",
      ...KINDS.filter((k) => isEntry(k) || k.name === "home").map(
        (k) =>
          `| \`${fileOf(k)}\` | ${shownAt(k)} | ${besides(k)} | ${cell(KIND_WORDS[k.name] ?? "")} |`,
      ),
      "| `src/content/site.yaml` | | | The settings pages share: the labels, each list page's filter groups and the recipe weights (Settings, below). |",
    ]),
    pages: KINDS.filter((k) => !isEntry(k) && k.name !== "home")
      .map((k) => `\`${k.folder}\``)
      .join(", "),
    keys: apart([
      "| Key | What it is |",
      "|---|---|",
      ...[...SHARED_KEYS, ...PAGE_KEYS].map((key) => `| \`${key}\` | ${cell(SHARED[key] ?? "")} |`),
    ]),
    rows: apart([
      "| Row | Its other keys | What it is |",
      "|---|---|---|",
      ...ROW_WORDS.map((word) => {
        const extra = ROW_KEYS[word].filter(
          (key) => !["id", "width", "after", "before", "time", "end"].includes(key),
        );
        return `| \`${word}\` | ${extra.map((key) => `\`${key}\``).join(", ") || "none"} | ${cell(ROWS[word])} |`;
      }),
    ]),
    facts: apart([
      KINDS.filter((kind) => isEntry(kind) || factKeys(kind, label).length)
        .map((k) => {
          const rows = fieldRows(jsonOf(z.object(k.facts(label))), docs, [k.name]);
          return `### ${k.name}\n\n${rows.length ? table(rows) : "No keys of its own."}`;
        })
        .join("\n\n"),
    ]),
    labels: apart([
      "| List | Labels |",
      "|---|---|",
      ...[...site.labels].map(
        ([path, list]) => `| \`${path}\` | ${cell(listed(list.values, list.words))} |`,
      ),
    ]),
    filters: apart([
      "| Kind | Group | Heading | Values |",
      "|---|---|---|---|",
      ...[...site.filters].flatMap(([kind, groups]) =>
        [...groups].map(
          ([param, g]) =>
            `| \`${kind}\` | \`${param}\` | ${cell(g.name)} | ${cell(g.values.values.length ? listed(g.values.values, g.values.words) : "from the entries")} |`,
        ),
      ),
    ]),
  };
};

/**
 * The guide with its blocks written from the repo's own registry and settings.
 *
 * @param site The settings in `site.yaml`.
 * @param root The repo the registry is read from.
 * @param guide The guide's text, whose words are kept.
 */
export const repoGuide = (
  site: Site,
  root = ".",
  guide = readFileSync(`${root}/${GUIDE}`, "utf8"),
): string =>
  fill(guide, guideBlocks(readFileSync(`${root}/${KINDS_FILE}`, "utf8"), site), "guide", GUIDE);
