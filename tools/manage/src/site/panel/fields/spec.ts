// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A kind's facts form, made from the schema the site builds with: each key the kind's rules hold
 * becomes one field of the kind its rule says (words, a number, a day, a link, a menu of labels
 * from site.yaml, tag chips, a switch, a growing list, pages picked by title), so a key the site
 * adds shows here with no change to the panel. {@link checkFacts} checks the facts as the site's
 * build would, with its messages. What the schema can't say (a key's name, that its words are
 * Markdown, a key the panel leaves to another screen) is in the hints beside it.
 *
 * Plain functions, run in the browser by the panel and in Node by the tool.
 *
 * @module
 */

import { z } from "zod";
import { type Kind, kindSchema, labelsFrom } from "@markurtz/content/kinds";
import { readPage, SHARED_KEYS } from "@markurtz/content/short";
import { type Site, wordsOf } from "@markurtz/content/site";
import { HINTS, keyName } from "./hints.ts";

/** What a field is, and so how it is drawn and what it writes. */
export type FieldType =
  /** One line of words. */
  | "text"
  /** Markdown, over several lines. */
  | "markdown"
  | "number"
  /** A year, a month or a day, as the key's rule allows. */
  | "date"
  /** A web address. */
  | "link"
  /** One of a list in site.yaml. */
  | "label"
  /** Any of a list in site.yaml, as chips. */
  | "labels"
  /** A page's tags, any of a list in site.yaml: the ones it has as chips, more found by typing. */
  | "tags"
  /** How large its card is in its list: one of a few numbers, 1 the default. */
  | "priority"
  /** On or off; on writes `true`, off takes the key out. */
  | "switch"
  /** One of a few fixed words. */
  | "choice"
  /** A growing list of lines. */
  | "list"
  /** Other pages, picked by title. */
  | "pages"
  /** Names picked from a list another page keeps, such as Toolkit's gear. */
  | "names"
  /** Links by their label: a web address, or a file of the page's own by number. */
  | "links"
  /** A group of fields under one key, there or not. */
  | "group"
  /** Titles held, each with its own dates when there was more than one. */
  | "titles"
  /** A table: rows of cells. */
  | "rows"
  /** One picture: a file of the page's own by number, dropped in, or a site picture by name. */
  | "picture";

/** One choice of a menu or a chip. */
export interface Choice {
  readonly value: string;
  /** What it shows as: the label's words in site.yaml, or the value. */
  readonly words: string;
}

/** One field of a facts form. */
export interface FieldSpec {
  /** Its key in page.yaml: `date` for a shared key, `facts.venue` for the kind's own. */
  readonly id: string;
  /** Its path in page.yaml. */
  readonly path: readonly string[];
  readonly label: string;
  /** What it takes, under the field. */
  readonly help?: string;
  readonly type: FieldType;
  readonly required: boolean;
  /** A menu's, a chip set's or a choice's values. */
  readonly choices?: readonly Choice[];
  /** The list in site.yaml a label field draws from, such as `software.kind`. */
  readonly labels?: string;
  /** A group's own fields. */
  readonly fields?: readonly FieldSpec[];
  /** Whether a number field takes whole numbers only. */
  readonly whole?: boolean;
  /** The kinds of page a pages field may pick, when not every page. */
  readonly kinds?: readonly string[];
  /** Where a names field's names come from, such as `toolkit`. */
  readonly names?: string;
  /** Whether words typed that are a whole number name a file of the page's own by that number. */
  readonly fileOr?: true;
}

/** A schema's definition, as zod keeps it. */
type Def = {
  readonly type: string;
  readonly innerType?: z.ZodType;
  readonly out?: z.ZodType;
  readonly element?: z.ZodType;
  readonly valueType?: z.ZodType;
  readonly options?: readonly z.ZodType[];
  readonly entries?: Readonly<Record<string, string>>;
  readonly values?: readonly unknown[];
  readonly shape?: Readonly<Record<string, z.ZodType>>;
};

const defOf = (s: z.ZodType): Def => (s as unknown as { def: Def }).def;
const metaOf = (s: z.ZodType): Record<string, unknown> =>
  (s.meta() as Record<string, unknown> | undefined) ?? {};

/** A schema without the wrappers that only make it optional, defaulted or read first. */
const unwrap = (
  s: z.ZodType,
): { core: z.ZodType; optional: boolean; meta: Record<string, unknown> } => {
  let core = s;
  let optional = false;
  let meta = metaOf(s);
  for (;;) {
    const d = defOf(core);
    if (d.type === "optional" || d.type === "default" || d.type === "nullable") {
      optional = true;
      core = d.innerType as z.ZodType;
    } else if (d.type === "pipe" && d.out) core = d.out;
    else break;
    // A new record each time: the one the schema's registry hands back is the live one.
    meta = Object.assign({}, metaOf(core), meta);
  }
  return { core, optional, meta };
};

/** Whether a schema is a string checked as a web address. */
const isUrl = (s: z.ZodType): boolean =>
  defOf(s).type === "string" && (s as unknown as { format?: string }).format === "url";

/** Whether a schema is a page's address: its rule says so itself, whatever its help reads. */
const isAddress = (meta: Record<string, unknown>): boolean => meta["x-pages"] === true;

/** A key written as a word, for a value no list or filter names: `professional` reads "Professional". */
const keyWords = (value: string): string =>
  /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u.test(value)
    ? `${value.charAt(0).toUpperCase()}${value.slice(1).replaceAll("-", " ")}`
    : value;

/**
 * The choices of a list in site.yaml, in its order, with their words: the list's own, or else the
 * words a filter group of the kind gives the value (a project's `3d-printing` reads "3D printing"),
 * or else the key itself as a word, never the raw key.
 */
const choicesOf = (site: Site, list: string, kind: string): Choice[] => {
  const groups = [...(site.filters.get(kind)?.values() ?? [])];
  return (site.labels.get(list)?.values ?? []).map((value) => {
    const own = wordsOf(site, list, value);
    const filtered = groups.find((g) => g.values.words[value] !== undefined)?.values.words[value];
    return { value, words: own !== value ? own : (filtered ?? keyWords(value)) };
  });
};

/** The field one schema makes, or none for one the form can't hold. */
const fieldOf = (
  kind: Kind,
  key: string,
  path: readonly string[],
  schema: z.ZodType,
  site: Site,
): FieldSpec | undefined => {
  // A group's own key falls back to the hint for its last two parts (`link.url`) every kind shares.
  const hint =
    HINTS[kind.name]?.[key] ??
    HINTS["*"]?.[key] ??
    HINTS["*"]?.[key.split(".").slice(-2).join(".")];
  if (hint?.hidden) return undefined;
  const { core, optional, meta } = unwrap(schema);
  const d = defOf(core);
  // A key the kind's rule forbids (a post's until) has no field: nothing written there would pass.
  if (d.type === "undefined") return undefined;
  const takes = meta["x-takes"];
  const help =
    hint?.help ??
    (typeof takes === "string" ? takes.charAt(0).toUpperCase() + takes.slice(1) : undefined);
  const base = {
    id: path.join("."),
    path,
    label: hint?.label ?? keyName(key),
    required: !optional,
    ...(help === undefined ? {} : { help }),
  };
  if (hint?.type) return { ...base, type: hint.type, ...(hint.fileOr && { fileOr: true }) };
  if (typeof meta["x-labels"] === "string")
    return {
      ...base,
      type: "label",
      labels: meta["x-labels"],
      choices: choicesOf(site, meta["x-labels"], kind.name),
    };
  if (key === "date" || key === "until") return { ...base, type: "date" };
  switch (d.type) {
    case "string":
      return { ...base, type: isUrl(core) ? "link" : "text" };
    case "number":
      return {
        ...base,
        type: "number",
        whole: (core as unknown as { format?: string }).format === "safeint",
      };
    case "literal":
      return d.values?.[0] === true ? { ...base, type: "switch" } : undefined;
    case "enum":
      return {
        ...base,
        type: "choice",
        choices: Object.values(d.entries as Readonly<Record<string, string>>).map((v) => ({
          value: v,
          words: v,
        })),
      };
    case "array": {
      const el = unwrap(d.element as z.ZodType);
      const list = el.meta["x-labels"];
      if (typeof list === "string")
        return {
          ...base,
          // A page's own tags can be many: they are found by typing rather than all shown.
          type: key === "tags" ? "tags" : "labels",
          labels: list,
          choices: choicesOf(site, list, kind.name),
        };
      if (typeof el.meta["x-names"] === "string")
        return { ...base, type: "names", names: el.meta["x-names"] };
      if (isAddress(el.meta)) {
        const kinds = el.meta["x-kinds"];
        return Array.isArray(kinds)
          ? { ...base, type: "pages", kinds: kinds.map(String) }
          : { ...base, type: "pages" };
      }
      if (defOf(el.core).type === "array") return { ...base, type: "rows" };
      if (defOf(el.core).type === "string") return { ...base, type: "list" };
      return undefined;
    }
    case "record":
      return { ...base, type: "links" };
    case "object": {
      const fields = Object.entries(d.shape as Readonly<Record<string, z.ZodType>>).flatMap(
        ([k, s]) => fieldOf(kind, `${key}.${k}`, [...path, k], s, site) ?? [],
      );
      return { ...base, type: "group", fields };
    }
    default:
      return undefined;
  }
};

/**
 * A kind's facts form: its dates, priority and tags, then its own keys, in the order its rules list
 * them. The keys other screens hold (title and summary in Details; pin and order on a list) are left
 * out.
 *
 * @param kind The page's kind.
 * @param site The settings, for the label lists.
 * @param only Just these keys (`venue`, `date`), such as the facts a new entry needs.
 */
export const specsOf = (kind: Kind, site: Site, only?: readonly string[]): FieldSpec[] => {
  const own = kind.facts(labelsFrom(site));
  const shared = new Set<string>(SHARED_KEYS);
  const fields: FieldSpec[] = [];
  // A kind that dates its pages narrows date; one that doesn't still takes the shared one.
  const isEntry = kind.folder.endsWith("/<slug>");
  const keys = [
    ...(isEntry ? ["date", "until", "priority"] : []),
    ...(isEntry || "tags" in own ? ["tags"] : []),
    ...Object.keys(own).filter((k) => !shared.has(k)),
  ];
  for (const key of new Set(keys)) {
    if (only && !only.includes(key)) continue;
    if (key === "priority") {
      fields.push(priorityField(kind, own[key] as z.ZodType | undefined));
      continue;
    }
    const schema =
      own[key] ??
      (key === "tags"
        ? z.array(z.string()).optional()
        : key === "until"
          ? z.string().optional()
          : z.string());
    const path = shared.has(key) ? [key] : ["facts", key];
    const field = fieldOf(kind, key, path, schema as z.ZodType, site);
    if (field) fields.push(field);
  }
  return fields;
};

/** What each priority does to a card in its list. */
const PRIORITY_DOES: Readonly<Record<number, string>> = {
  1: "1 a third of a row",
  2: "2 two thirds",
  3: "3 the whole row",
};

/** What a priority field's hover says, for the numbers it takes. */
const priorityHelp = (values: readonly number[]): string =>
  `Its card's size in its list: ${values.map((v) => PRIORITY_DOES[v] ?? String(v)).join(", ")}. Higher comes first on Home.`;

/** The priorities every page may take, when its kind narrows none. */
const PRIORITIES = [1, 2, 3] as const;

/**
 * A page's priority as a field: the numbers its kind's rule allows (Software takes 1 or 2), each a
 * choice, 1 the default.
 */
const priorityField = (kind: Kind, own: z.ZodType | undefined): FieldSpec => {
  const values = own
    ? (defOf(unwrap(own).core).options ?? []).flatMap((o) =>
        (defOf(o).values ?? []).filter((v): v is number => typeof v === "number"),
      )
    : [];
  const hint = HINTS[kind.name]?.["priority"] ?? HINTS["*"]?.["priority"];
  const taken = values.length ? values : PRIORITIES;
  return {
    id: "priority",
    path: ["priority"],
    label: hint?.label ?? "Priority",
    help: hint?.help ?? priorityHelp(taken),
    type: "priority",
    required: false,
    choices: taken.map((v) => ({
      value: String(v),
      words: String(v),
    })),
  };
};

/** The facts a form edits, as page.yaml holds them: the shared keys at the top, the rest under facts. */
export type Short = Readonly<Record<string, unknown>>;

/**
 * Whether a page's facts pass the kind's rules, as the site's build checks them: the site's
 * message for each problem, by the field's id (`facts.venue`, `date`); a problem no field holds is
 * under `""`.
 *
 * @param kind The page's kind.
 * @param site The settings.
 * @param short The page document as page.yaml holds it, with the form's values in it.
 */
export const checkFacts = (kind: Kind, site: Site, short: Short): Map<string, string> => {
  const read = readPage(short, kind.shape);
  const found = new Map<string, string>();
  const put = (path: readonly PropertyKey[], message: string): void => {
    const at = path.filter((p): p is string | number => typeof p !== "symbol");
    const id = at[0] === "facts" ? at.slice(0, 2).join(".") : String(at[0] ?? "");
    if (!found.has(id)) found.set(id, message);
    if (at[0] !== "facts") return;
    // Under a group's own field too (`facts.build.link`), so the field that broke the rule says so.
    for (let deep = 3; deep <= at.length && typeof at[deep - 1] === "string"; deep += 1) {
      const own = at.slice(0, deep).join(".");
      if (!found.has(own)) found.set(own, message);
    }
  };
  for (const i of read.issues) put(i.path, i.message);
  const checked = kindSchema(kind, labelsFrom(site)).safeParse(read.page);
  if (!checked.success)
    for (const i of checked.error.issues) put(read.where(i.path as (string | number)[]), i.message);
  return found;
};

/** A page document with one value set, or taken out when empty, at a field's path. */
export const withValue = (short: Short, path: readonly string[], value: unknown): Short => {
  const [head, ...rest] = path;
  if (head === undefined) return short;
  const empty = value === undefined || value === "" || (Array.isArray(value) && value.length === 0);
  if (rest.length === 0) {
    const { [head]: _, ...others } = short;
    return empty ? others : { ...short, [head]: value };
  }
  const inner = short[head];
  const next = withValue(
    typeof inner === "object" && inner !== null && !Array.isArray(inner) ? (inner as Short) : {},
    rest,
    value,
  );
  if (Object.keys(next).length === 0) {
    const { [head]: _, ...others } = short;
    return others;
  }
  return { ...short, [head]: next };
};

/** A field's value in a page document. */
export const valueAt = (short: Short, path: readonly string[]): unknown =>
  path.reduce<unknown>(
    (at, key) =>
      typeof at === "object" && at !== null ? (at as Record<string, unknown>)[key] : undefined,
    short,
  );
