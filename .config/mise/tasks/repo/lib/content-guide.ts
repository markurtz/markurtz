// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Writes `content/README.md` (test pass N-027): each content folder and its fields, the checked
 * lists from `labels.yaml`, held marks, and media and tags. The fields come from the content
 * schema (`src/lib/content/schema.ts`): their names, whether they're required and their kind from
 * Zod, and their meaning from the doc comment above each one. `readme.ts` writes it with the
 * README, so `repo:format` keeps it current and `--check` fails when it's stale.
 *
 * @module
 */

import { readFileSync } from "node:fs";
import ts from "typescript";
import { z } from "zod";
import { DOCUMENT_SCHEMAS } from "../../../../../src/lib/content/files.ts";
import {
  DOCUMENTS,
  type Labels,
  pageSchema,
  RECORDS,
  schemasFor,
} from "../../../../../src/lib/content/schema.ts";

/** The guide, relative to the repo. */
export const GUIDE = "content/README.md";

/** Where the field comments are read from. */
export const SCHEMA_FILE = "src/lib/content/schema.ts";

/** A JSON Schema node, as much of it as the guide reads. */
interface Node {
  readonly type?: string | readonly string[];
  readonly items?: Node;
  readonly properties?: Readonly<Record<string, Node>>;
  readonly required?: readonly string[];
  readonly anyOf?: readonly Node[];
  readonly const?: unknown;
  readonly enum?: readonly unknown[];
  readonly format?: string;
  readonly pattern?: string;
  readonly additionalProperties?: Node | boolean;
  readonly "x-labels"?: string;
}

/** What each schema variable's fields mean: `variable.field` and `field` alone → its comment. */
export interface FieldDocs {
  readonly byVariable: ReadonlyMap<string, string>;
  readonly byField: ReadonlyMap<string, string>;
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
 * A field name with one meaning across the file is also keyed by itself.
 */
export const fieldDocs = (source: string): FieldDocs => {
  const file = ts.createSourceFile(SCHEMA_FILE, source, ts.ScriptTarget.Latest, true);
  const byVariable = new Map<string, string>();
  const variables = new Map<string, string>();
  const seen = new Map<string, Set<string>>();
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
        seen.set(field, (seen.get(field) ?? new Set()).add(doc));
      }
    }
    ts.forEachChild(node, (child) => visit(child, inside));
  };
  visit(file, "");
  const byField = new Map(
    [...seen]
      .filter(([, docs]) => docs.size === 1)
      .map(([field, docs]) => [field, [...docs][0] ?? ""]),
  );
  return { byVariable, byField, variables };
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
  img: "Its picture's key in media.yaml.",
  yt: "Its YouTube video's id.",
  url: "Where it lives.",
  excerpt: "A short summary shown in lists.",
  read: "Minutes to read; 4 when it isn't given.",
  date: "When it was published, as YYYY-MM-DD.",
  section: "The blog section it's listed under.",
  sub: "The sub-section it's listed under.",
  lang: "Its language.",
  kind: "What kind of record it is.",
  status: "Where it stands, shown as a badge.",
  key: "Its folder on the media host, such as studio/antarctica/01.",
  width: "Its width in pixels.",
  height: "Its height in pixels.",
  widths: "The widths it's stored at on the media host.",
  placeholder: "No file yet: the placeholder image is shown instead.",
  titles: "Each title held there, newest first.",
  venue: "Where it was published or given.",
  updated: "When it was last checked, as shown.",
};

/** A cell's text, with pipes escaped. */
const cell = (text: string): string => text.replace(/\|/g, "\\|").replace(/\n/g, " ");

/** What kind of value a field takes, in words. */
export const kindOf = (node: Node): string => {
  if (node["x-labels"]) return `one of the ${node["x-labels"]} labels`;
  if (node.anyOf) return [...new Set(node.anyOf.map(kindOf))].join(" or ");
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
  return "any value";
};

/** A schema's JSON Schema: the shape a YAML file is written in. */
const jsonOf = (schema: z.ZodType): Node =>
  z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Node;

/** The fields of an object node, as table rows. */
export const fieldRows = (node: Node, docs: FieldDocs, variables: readonly string[]): string[] => {
  const required = new Set(node.required ?? []);
  return Object.entries(node.properties ?? {}).map(([field, value]) => {
    const doc =
      variables.map((v) => docs.byVariable.get(`${v}.${field}`)).find(Boolean) ??
      SHARED[field] ??
      "";
    return `| \`${field}\` | ${required.has(field) ? "yes" : "no"} | ${cell(kindOf(value))} | ${cell(doc)} |`;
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
    "<!-- Generated by .config/mise/tasks/repo/lib/readme.ts from src/lib/content/schema.ts and content/labels.yaml. Edit those, then run `mise run format`. -->",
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
        `| \`content/${name}/\` | One YAML file per record. ${cell(docs.variables.get(variables.get(name) ?? name) ?? "")} |`,
    ),
    "| `content/posts/<folder>/index.mdx` | A post the site hosts: front matter, then the post in MDX. |",
    ...DOCUMENTS.map(
      (name) => `| \`content/${name}.yaml\` | ${cell(docs.variables.get(`${name}Schema`) ?? "")} |`,
    ),
    "| `content/pages/<lang>/<page>.md` | Each page's words: front matter for its head and short copy, the body for its prose. |",
    "",
    "## Held facts",
    "",
    "A fact that isn't settled yet is marked, never guessed silently. Preview builds show the marks, and a release stops while any is left (`node .github/scripts/release.mjs held` lists them).",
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
    "The front matter of `content/posts/<folder>/index.mdx`.",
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
        out.push(
          "",
          `Each of \`${field}\`:`,
          "",
          table(fieldRows(item, docs, [`${name}Schema`, "mediaFacts"])),
        );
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
    "`media.yaml` lists every photo and film by key, a folder on the media host such as `studio/antarctica/01`. A placeholder has no file yet and shows the placeholder image. The media helper (`mise run web:setup --media <folder>`) adds real photos: it sizes them, uploads them and writes their entries, with each photo's capture time and its tags from Lightroom keywords. Tags come from `labels.yaml`'s `media` lists. DEVELOPING.md has the steps.",
    "",
  );
  return out.join("\n");
};

/** The guide for the repo's own schema and labels. */
export const repoGuide = (labels: Labels, root = "."): string =>
  contentGuide(readFileSync(`${root}/${SCHEMA_FILE}`, "utf8"), labels);
