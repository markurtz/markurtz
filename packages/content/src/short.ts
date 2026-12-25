// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The page document's short form, as `page.yaml` holds it, and the model the site lays pages out
 * from. On disk a page is its shared keys, its kind's own keys under `facts`, `top` and `covers`,
 * and `body`: one list, read top to bottom, each row starting with the word for what it is. A
 * section row takes its rule's parts and its `look`; `rest: hidden` after the body leaves the
 * pictures no section takes (Everything else) off it.
 *
 * ```yaml
 * title: Silence at the Bottom of the World
 * date: 2024-12-23
 * facts: { region: Polar, place: The Antarctic Peninsula }
 * covers: [1, 14]
 * body:
 *   - text: Ending 2024 in Antarctica was…
 *   - section: The Drake Passage
 *     from: 2024-12-24
 *     to: 2024-12-25
 *   - text: Forty-foot swells the first night.
 *     after: 6
 * ```
 *
 * {@link readPage} turns it into the model (schema.ts): the shared and own keys side by side, and
 * `top`, `intro`, `flow`, `sections` and `blocks`, with every section's and block's id made from
 * where it is. {@link writePage} turns a model back, writing an id only where it isn't the one the
 * reader would make. A kind says how its pages are laid out ({@link PageShape}): by when each
 * picture was taken, or as written, and whether a first text row is its intro.
 *
 * @module
 */

import {
  COOK_FILES,
  LAYOUTS,
  type Block,
  type Flow,
  type GearItem,
  type Section,
} from "./schema.ts";

/** The words a body row starts with, one per kind of row. */
export const ROW_WORDS = [
  "section",
  "text",
  "note",
  "media",
  "place",
  "cards",
  "gear",
  "cook",
] as const;

/** What a body row is. */
export type RowWord = (typeof ROW_WORDS)[number];

/** The shared keys, in the order a page writes them. */
export const SHARED_KEYS = [
  "title",
  "summary",
  "date",
  "until",
  "tags",
  "draft",
  "pin",
  "priority",
] as const;

/** The keys of a page's short form besides the shared ones, in the order a page writes them. */
export const PAGE_KEYS = ["top", "covers", "facts", "body", "rest"] as const;

/** The parts of a section's rule, written on its row. */
const RULE_KEYS = ["from", "to", "places", "who", "what", "scene", "camera", "kind", "items"];

/** Keys every row but a section's takes: its id, width and where it sits. */
const PLACING_KEYS = ["id", "width", "after", "before", "time", "end"];

/** The keys each kind of row takes besides its word. */
export const ROW_KEYS: Readonly<Record<RowWord, readonly string[]>> = {
  section: ["id", ...RULE_KEYS, "look"],
  text: PLACING_KEYS,
  note: PLACING_KEYS,
  media: [...PLACING_KEYS, "caption"],
  place: [...PLACING_KEYS, "look"],
  cards: [...PLACING_KEYS, "more", "filters", "where", "limit"],
  gear: [...PLACING_KEYS, "summary", "hidden", "groups", "past"],
  cook: PLACING_KEYS,
};

/** How a kind lays its pages out. */
export interface PageShape {
  /** By when each picture was taken (`time`), or in the order written. */
  readonly flow: Flow;
  /** Whether a text row that leads the body is the page's intro, the words under its top. */
  readonly intro: boolean;
}

/** A body row as written: its word and its extras. */
export type Row = Readonly<Record<string, unknown>>;

/** A page's short form, as `page.yaml` holds it. */
export interface ShortPage {
  readonly [key: string]: unknown;
  readonly facts?: Readonly<Record<string, unknown>>;
  readonly body?: readonly Row[];
}

/** A page as the model holds it: its keys, its kind's own keys, and its layout. */
export type ModelPage = Record<string, unknown> & {
  readonly flow: Flow;
  readonly sections: readonly Section[];
  readonly blocks: readonly Block[];
};

/** A problem with a page's short form, by where it is in the file. */
export interface ShortIssue {
  readonly path: readonly (string | number)[];
  readonly message: string;
}

/** What {@link readPage} gives: the model, the problems the short form alone shows, and where each part came from. */
export interface ReadPage {
  /** The page as the model holds it, to be checked by its kind's schema. */
  readonly page: Record<string, unknown>;
  readonly issues: readonly ShortIssue[];
  /**
   * Where a part of the model came from in the file: a model path (`["blocks", 2, "text"]`) as a
   * path in `page.yaml` (`["body", 4, "text"]`), for the schema's messages.
   */
  readonly where: (path: readonly PropertyKey[]) => (string | number)[];
}

/** Ids the layout gives its own rows. */
const RESERVED = /^(?:day-\d+|part-.*|lead|rest)$/;

/**
 * A heading's id: its words in lower case, joined by hyphens, accents dropped (`Jökulsárlón` is
 * `jokulsarlon`) and anything else left out; `section` when nothing is left.
 */
export const headingId = (title: string): string =>
  title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "") || "section";

/**
 * An id the reader makes, kept clear of the layout's own: `section-` goes in front of one. With
 * {@link headingId} it is the anchor the site gives a section's heading (before any number a
 * second of the same words takes).
 */
export const safeId = (id: string): string => (RESERVED.test(id) ? `section-${id}` : id);

/** A path's parts, numbers kept as numbers. */
const plain = (p: readonly PropertyKey[]): (string | number)[] =>
  p.map((k) => (typeof k === "number" ? k : String(k)));

/** A block id the reader makes from its place (`<section>-b<n>`, `words-b<n>`): never written. */
const POSITIONAL = /^[a-z0-9-]+-b\d+$/;

/** A plain object, not a list or a value. */
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * A row's word: the one of {@link ROW_WORDS} among its keys, wherever it is written. Undefined for
 * a row with none or with more than one, which is no row the format takes.
 */
export const rowWord = (row: unknown): RowWord | undefined => {
  if (!isObject(row)) return undefined;
  const words = ROW_WORDS.filter((w) => w in row);
  return words.length === 1 ? words[0] : undefined;
};

/** A row's word, or the problem with it. */
const wordOf = (row: Row): RowWord | string => {
  const word = rowWord(row);
  if (word) return word;
  const words = ROW_WORDS.filter((w) => w in row);
  return words.length === 0
    ? `a row starts with one of: ${ROW_WORDS.join(", ")}`
    : `a row has one word, not ${words.join(" and ")}`;
};

/** What the reader builds from the body: never written as keys, under facts or beside title. */
const MODEL_KEYS = new Set(["intro", "flow", "sections", "blocks"]);

/** The keys that say where a row sits: a row takes one of them at most. */
const PLACINGS = ["after", "before", "time", "end"] as const;

/** A run of gear as written: a name, `name: why`, or `name: { why, exif }`. */
const gearItem = (item: unknown): GearItem | unknown => {
  if (typeof item === "string") return { name: item };
  if (!isObject(item)) return item;
  // Written out in full: `{ name, why, exif }`.
  if ("name" in item && Object.keys(item).every((k) => ["name", "why", "exif"].includes(k)))
    return item;
  const entries = Object.entries(item);
  if (entries.length !== 1) return item;
  const [name, value] = entries[0] as [string, unknown];
  if (typeof value === "string") return { name, why: value };
  if (isObject(value)) return { name, ...value };
  return value === null ? { name } : item;
};

/** A run of gear as a page writes it: the shortest of the three forms. */
const gearRow = (item: GearItem): unknown => {
  const { name, why, exif } = item;
  if (exif) return { [name]: { ...(why !== undefined && { why }), exif } };
  return why === undefined ? name : { [name]: why };
};

/** A hand-picked card as written: an address, or `address: its own line`. */
const pickOf = (entry: unknown): unknown => {
  if (typeof entry === "string") return { path: entry };
  if (isObject(entry)) {
    const entries = Object.entries(entry);
    if (entries.length === 1) {
      const [path, text] = entries[0] as [string, unknown];
      return { path, text };
    }
  }
  return entry;
};

/**
 * A page's short form as the model: shared and own keys side by side, its top, intro, flow,
 * sections and blocks. Unknown keys and rows are reported, and the rest is read as far as it goes,
 * so the kind's schema can report the rest.
 *
 * @param raw The page as YAML gives it.
 * @param shape How the page's kind lays it out.
 */
export const readPage = (raw: unknown, shape: PageShape): ReadPage => {
  const issues: ShortIssue[] = [];
  const doc: ShortPage = isObject(raw) ? raw : {};
  if (!isObject(raw)) issues.push({ path: [], message: "a page is a list of keys, such as title" });
  const page: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(doc)) {
    if ((SHARED_KEYS as readonly string[]).includes(key)) page[key] = value;
    else if (!(PAGE_KEYS as readonly string[]).includes(key))
      issues.push({
        path: [key],
        message: `"${key}" is not a page key: a kind's own keys go under facts`,
      });
  }
  // The model's own keys from facts, a shared key's place kept for its schema to refuse.
  const facts = doc.facts;
  if (facts !== undefined && !isObject(facts))
    issues.push({ path: ["facts"], message: "facts is a list of the kind's own keys" });
  const factKeys = new Set<string>();
  if (isObject(facts))
    for (const [key, value] of Object.entries(facts)) {
      // A shared key under facts would be lifted onto the page, and a model key replaced unseen.
      if (MODEL_KEYS.has(key))
        issues.push({
          path: ["facts", key],
          message: `"${key}" is made from the body, not a fact: leave it out`,
        });
      else if (
        (SHARED_KEYS as readonly string[]).includes(key) ||
        (PAGE_KEYS as readonly string[]).includes(key)
      )
        issues.push({
          path: ["facts", key],
          message: `"${key}" is a page key, not a fact: write it beside title`,
        });
      else {
        page[key] = value;
        factKeys.add(key);
      }
    }
  if (doc.top !== undefined || doc.covers !== undefined)
    page["top"] = {
      ...(doc.top !== undefined && { layout: doc.top }),
      ...(doc.covers !== undefined && { covers: doc.covers }),
    };
  page["flow"] = shape.flow;
  // `rest: hidden` leaves the pictures no section takes off the body.
  if (doc["rest"] !== undefined) page["rest"] = doc["rest"];

  const sections: Record<string, unknown>[] = [];
  const blocks: Record<string, unknown>[] = [];
  const sectionRows: number[] = [];
  const blockRows: number[] = [];
  const body = doc.body;
  if (body !== undefined && !Array.isArray(body))
    issues.push({ path: ["body"], message: "body is a list of rows, such as - text: …" });
  const rows: readonly unknown[] = Array.isArray(body) ? body : [];
  // Ids written by hand are taken first, so one the reader makes never repeats one.
  const taken = new Set<string>(
    rows.flatMap((row) => (isObject(row) && typeof row["id"] === "string" ? [row["id"]] : [])),
  );
  /**
   * The first of `base`, `base-1`, `base-2`… that is free; one the layout keeps for its own rows
   * (`day-2`, `part-…`, `lead`, `rest`) takes `section-` in front.
   */
  const fresh = (base: string): string => {
    let id = safeId(base);
    for (let k = 1; taken.has(id); k += 1) id = safeId(`${base}-${k}`);
    taken.add(id);
    return id;
  };
  let section: string | undefined;
  let n = 0;
  rows.forEach((value, r) => {
    if (!isObject(value)) {
      issues.push({
        path: ["body", r],
        message: "a row is a word and its content, such as - text: …",
      });
      return;
    }
    const word = wordOf(value);
    if (!(ROW_WORDS as readonly string[]).includes(word)) {
      issues.push({ path: ["body", r], message: word });
      return;
    }
    const kind = word as RowWord;
    for (const key of Object.keys(value))
      if (key !== kind && !ROW_KEYS[kind].includes(key))
        issues.push({
          path: ["body", r, key],
          message: `a ${kind} row takes ${ROW_KEYS[kind].join(", ")}, not ${key}`,
        });
    const extra = (key: string) => value[key];
    if (kind === "section") {
      const title = value["section"];
      const own = extra("id");
      // A section's id is its title's, as the site's Markdown would give the heading; a second of
      // the same words gets the next number, and one the layout keeps takes a word more.
      const id: unknown = own ?? fresh(typeof title === "string" ? headingId(title) : "section");
      const rule = Object.fromEntries(
        RULE_KEYS.filter((k) => value[k] !== undefined).map((k) => [k, value[k]]),
      );
      sections.push({
        id,
        ...(title !== null && title !== undefined && title !== "" && { title }),
        ...(Object.keys(rule).length > 0 && { rule }),
        ...(value["look"] !== undefined && { look: value["look"] }),
      });
      sectionRows.push(r);
      section = typeof id === "string" ? id : undefined;
      n = 0;
      return;
    }
    // The first text row, leading the body, is the intro of a kind that has one.
    if (
      kind === "text" &&
      shape.intro &&
      r === 0 &&
      Object.keys(value).length === 1 &&
      typeof value["text"] === "string"
    ) {
      page["intro"] = value["text"];
      return;
    }
    if (value["end"] !== undefined && (shape.flow !== "time" || section === undefined))
      issues.push({
        path: ["body", r, "end"],
        message:
          shape.flow === "time"
            ? "end: true puts a row after its section's pictures: this row is under no section"
            : "end: true is for a page laid out by time; on this page a row sits where it is written",
      });
    if (value["end"] !== undefined && value["end"] !== true)
      issues.push({
        path: ["body", r, "end"],
        message: "end takes true alone: leave it out for a row that leads its section",
      });
    const placings = PLACINGS.filter((key) => value[key] !== undefined);
    if (placings.length > 1)
      issues.push({
        path: ["body", r, placings[1] as string],
        message: `a row sits in one place: it has ${placings.join(" and ")}`,
      });
    const at = (() => {
      for (const key of ["after", "before", "time"] as const)
        if (value[key] !== undefined) return { [key]: value[key] };
      if (section === undefined) return undefined;
      // A row under a section: in a written page it follows the section's words, in order; in a page
      // laid out by time it leads the section's pictures, or follows them with `end: true`.
      return shape.flow === "written" || value["end"] === true
        ? { end: section }
        : { start: section };
    })();
    let id = extra("id");
    if (id === undefined) {
      do n += 1;
      while (taken.has(`${section ?? "words"}-b${n}`));
      id = `${section ?? "words"}-b${n}`;
      taken.add(id as string);
    }
    const base = {
      id,
      ...(extra("width") !== undefined && { width: extra("width") }),
      ...(at && { at }),
    };
    const content = value[kind];
    const block: Record<string, unknown> = (() => {
      switch (kind) {
        case "text":
        case "note":
          return { ...base, type: kind, text: content };
        case "media":
          return {
            ...base,
            type: "media",
            items: content,
            ...(extra("caption") !== undefined && { caption: extra("caption") }),
          };
        case "place":
          return {
            ...base,
            type: "place",
            places: content,
            ...(extra("look") !== undefined && { look: extra("look") }),
          };
        case "cards":
          return {
            ...base,
            type: "cards",
            ...(Array.isArray(content) ? { pick: content.map(pickOf) } : { from: content }),
            ...Object.fromEntries(
              (["more", "filters", "where", "limit"] as const)
                .filter((k) => value[k] !== undefined)
                .map((k) => [k, value[k]]),
            ),
          };
        case "gear": {
          const groups = extra("groups");
          const past = extra("past");
          return {
            ...base,
            type: "gear",
            name: content,
            summary: extra("summary"),
            ...(extra("hidden") !== undefined && { hidden: extra("hidden") }),
            groups: isObject(groups)
              ? Object.entries(groups).map(([name, items]) => ({
                  name,
                  items: Array.isArray(items) ? items.map(gearItem) : items,
                }))
              : groups,
            ...(past !== undefined && { past: Array.isArray(past) ? past.map(gearItem) : past }),
          };
        }
        case "cook":
          return { ...base, type: "cook", file: content };
      }
    })();
    blocks.push(block);
    blockRows.push(r);
  });
  page["sections"] = sections;
  page["blocks"] = blocks;

  /** A model key inside a block, as the key a row writes it with. */
  const rowKey = (block: number, key: PropertyKey): PropertyKey => {
    const type = (blocks[block] as { type?: unknown } | undefined)?.type;
    if (key === "type") return typeof type === "string" ? type : key;
    if (key === "at") {
      const at = (blocks[block] as { at?: Record<string, unknown> } | undefined)?.at ?? {};
      const k = Object.keys(at)[0];
      return k === "start" || k === "end" || k === undefined ? "section" : k;
    }
    const words: Record<string, string> = {
      text: typeof type === "string" && type === "note" ? "note" : "text",
      items: "media",
      places: "place",
      pick: "cards",
      from: "cards",
      name: "gear",
      file: "cook",
    };
    return words[String(key)] ?? key;
  };
  const where = (path: readonly PropertyKey[]): (string | number)[] => {
    const [head, i, key, ...rest] = path;
    if (head === "blocks" && typeof i === "number") {
      const row = blockRows[i] ?? i;
      if (key === undefined) return ["body", row];
      // A gear block's groups are written as a map by name.
      if (key === "groups" && typeof rest[0] === "number") {
        const group = (blocks[i] as { groups?: { name?: unknown }[] } | undefined)?.groups?.[
          rest[0]
        ];
        return ["body", row, "groups", String(group?.name ?? rest[0]), ...plain(rest.slice(2))];
      }
      return ["body", row, String(rowKey(i, key)), ...plain(rest)];
    }
    if (head === "sections" && typeof i === "number") {
      const row = sectionRows[i] ?? i;
      if (key === undefined) return ["body", row];
      if (key === "rule") return ["body", row, ...plain(rest)];
      return ["body", row, key === "title" ? "section" : String(key), ...plain(rest)];
    }
    if (head === "intro") return ["body", 0, "text"];
    if (head === "top")
      return i === "covers"
        ? ["covers", ...plain(key === undefined ? [] : [key, ...rest])]
        : ["top"];
    // Any other key is a kind's own, written under facts.
    const own =
      typeof head === "string" &&
      (factKeys.has(head) ||
        !([...SHARED_KEYS, "flow", "sections", "blocks", "rest"] as readonly string[]).includes(
          head,
        ));
    return own ? ["facts", ...plain(path)] : plain(path);
  };
  return { page, issues, where };
};

/** A block's row: its word and content, then its extras. */
const rowOf = (block: Block): Record<string, unknown> => {
  const base = {
    ...(block.width !== undefined && { width: block.width }),
  };
  switch (block.type) {
    case "text":
    case "note":
      return { [block.type]: block.text, ...base };
    case "media":
      return {
        media: block.items,
        ...(block.caption !== undefined && { caption: block.caption }),
        ...base,
      };
    case "place":
      return { place: block.places, ...(block.look !== "line" && { look: block.look }), ...base };
    case "cards":
      return {
        cards: block.pick
          ? block.pick.map((p) => (p.text === undefined ? p.path : { [p.path]: p.text }))
          : block.from,
        ...(block.filters && { filters: block.filters }),
        ...(block.where && { where: block.where }),
        ...(block.limit !== undefined && { limit: block.limit }),
        ...(block.more !== undefined && { more: block.more }),
        ...base,
      };
    case "gear":
      return {
        gear: block.name,
        summary: block.summary,
        ...(block.hidden && { hidden: true }),
        ...(block.groups.length > 0 && {
          groups: Object.fromEntries(block.groups.map((g) => [g.name, g.items.map(gearRow)])),
        }),
        ...(block.past && { past: block.past.map(gearRow) }),
        ...base,
      };
    case "cook":
      return { cook: block.file, ...base };
  }
};

/**
 * A page in the model as its short form, for `page.yaml`: the shared keys first, then `top`,
 * `covers`, `facts`, `body` and `rest`. An id is written only where the reader would make another.
 *
 * @param page The page as the model holds it, checked.
 * @param shape How the page's kind lays it out.
 * @param own The kind's own keys, which go under `facts`; any other key is left out.
 * @param was The page as it was written, if it was: a block tied to a picture or a time stays
 *   under the section it was written under, and an id written by hand is written again.
 */
export const writePage = (
  page: ModelPage,
  shape: PageShape,
  own: readonly string[],
  was?: unknown,
): ShortPage => {
  const out: Record<string, unknown> = {};
  // No tags is the same as none written.
  for (const key of SHARED_KEYS)
    if (page[key] !== undefined && !(key === "tags" && (page[key] as unknown[]).length === 0))
      out[key] = page[key];
  const top = page["top"] as { layout?: string; covers?: readonly unknown[] } | undefined;
  if (top?.layout !== undefined) out["top"] = top.layout;
  if (top?.covers !== undefined) out["covers"] = top.covers;
  const facts = Object.fromEntries(
    own.filter((k) => page[k] !== undefined).map((k) => [k, page[k]]),
  );
  if (Object.keys(facts).length > 0) out["facts"] = facts;

  const rows: { row: Record<string, unknown>; id?: string; keep?: boolean }[] = [];
  const intro = page["intro"];
  if (typeof intro === "string") {
    if (!shape.intro) throw new Error("this kind of page has no intro: its words are text rows");
    rows.push({ row: { text: intro } });
  }
  const homes = homesIn(was, shape);
  // A section the old page had and this one doesn't is no home: its blocks would be written under
  // nothing and lost.
  const live = new Set(page.sections.map((s) => s.id));
  // Each block's section, or none for one that leads the page. A block tied to a picture or a
  // time sits anywhere: it stays under the section it was written under, else under the one its
  // id was made in, else beside the block before it.
  const home = new Map<Block, string | undefined>();
  let before: string | undefined;
  for (const b of page.blocks) {
    const edge = placed(b);
    const tied = timed(b);
    const at =
      edge ??
      (Object.keys(tied).length === 0
        ? undefined
        : homes.has(b.id) && (homes.get(b.id) === undefined || live.has(homes.get(b.id) as string))
          ? homes.get(b.id)
          : (page.sections.find(
              (s) => b.id.startsWith(`${s.id}-b`) && /^\d+$/.test(b.id.slice(s.id.length + 2)),
            )?.id ?? before));
    home.set(b, at);
    before = at;
  }
  const inSection = (id: string | undefined) => page.blocks.filter((b) => home.get(b) === id);
  for (const b of inSection(undefined)) rows.push({ row: { ...rowOf(b), ...timed(b) }, id: b.id });
  for (const s of page.sections) {
    rows.push({
      row: { section: s.title ?? null, ...s.rule, ...(s.look !== undefined && { look: s.look }) },
      id: s.id,
    });
    // A section's own words are a text row under its heading, as page.yaml writes them.
    if (s.text !== undefined) rows.push({ row: { text: s.text } });
    const under = inSection(s.id);
    for (const b of under.filter((x) => atEdge(x, "start"))) rows.push({ row: rowOf(b), id: b.id });
    for (const b of under.filter((x) => placed(x) === undefined))
      rows.push({ row: { ...rowOf(b), ...timed(b) }, id: b.id });
    for (const b of under.filter((x) => atEdge(x, "end")))
      rows.push({
        row: { ...rowOf(b), ...(shape.flow === "time" && { end: true }) },
        id: b.id,
      });
  }
  // A plain text row leading a page with no intro would read back as its intro: its id keeps it a block.
  const first = rows[0];
  if (
    shape.intro &&
    typeof intro !== "string" &&
    first?.id !== undefined &&
    Object.keys(first.row).length === 1 &&
    "text" in first.row
  ) {
    first.row["id"] = first.id;
    first.keep = true;
  }
  // Ids written by hand are written again first, so the reader reserves them before it makes any:
  // the old page's own, and a section's that its title wouldn't give.
  const hand = handIdsIn(was);
  for (const r of rows)
    if (
      r.id !== undefined &&
      !r.keep &&
      (hand.has(r.id) || ("section" in r.row && !madeFrom(r.id, r.row["section"])))
    )
      r.row["id"] = r.id;
  const body = rows.map(({ row }) => row);
  const intro0 = shape.intro ? intro : undefined;
  // Ids: read the rows back and write the first id the reader makes another of, until none is
  // left. A block's id of the reader's own pattern is its place, so it is never written: it
  // follows the row. Each pass writes one id, so there are at most as many passes as rows.
  for (let pass = 0; pass <= rows.length; pass += 1) {
    const read = readPage({ body }, shape).page as { sections: Section[]; blocks: Block[] };
    let s = 0;
    let k = 0;
    const wrong = rows.find(({ row, id, keep }, i) => {
      if (i === 0 && typeof intro0 === "string") return false;
      const isSection = "section" in row;
      const made = isSection ? read.sections[s++]?.id : read.blocks[k++]?.id;
      if (id === undefined || keep || "id" in row || (!isSection && POSITIONAL.test(id)))
        return false;
      return made !== id;
    });
    if (!wrong) break;
    wrong.row["id"] = wrong.id;
  }
  if (body.length > 0) out["body"] = body;
  if (page["rest"] !== undefined) out["rest"] = page["rest"];
  return out;
};

/** The ids a page as it was written gives its rows by hand. */
const handIdsIn = (was: unknown): Set<string> => {
  const body = isObject(was) && Array.isArray(was["body"]) ? (was["body"] as unknown[]) : [];
  return new Set(
    body.flatMap((row) => (isObject(row) && typeof row["id"] === "string" ? [row["id"]] : [])),
  );
};

/** Whether a section's id is one the reader would make from its title: its words, or numbered. */
const madeFrom = (id: string, title: unknown): boolean => {
  const base = typeof title === "string" ? headingId(title) : "section";
  // One the layout keeps took a word more: `section-day-1` is `day-1` made from Day.
  const bare = id.startsWith("section-") && RESERVED.test(id.slice(8)) ? id.slice(8) : id;
  return (
    bare === base || (bare.startsWith(`${base}-`) && /^\d+$/.test(bare.slice(base.length + 1)))
  );
};

/** A block's section, when it is placed at one of the section's edges. */
const placed = (b: Block): string | undefined => {
  const at = b.at;
  return at && ("start" in at ? at.start : "end" in at ? at.end : undefined);
};

/** Whether a block is placed at a section's start or end. */
const atEdge = (b: Block, edge: "start" | "end"): boolean => b.at !== undefined && edge in b.at;

/** A block's place by a picture or a time, as its row writes it: `after`, `before` or `time`. */
const timed = (b: Block): Record<string, unknown> =>
  b.at && !("start" in b.at || "end" in b.at) ? { ...b.at } : {};

/** The section each block sat under in a page as it was written, by the block's id. */
const homesIn = (was: unknown, shape: PageShape): Map<string, string | undefined> => {
  const homes = new Map<string, string | undefined>();
  if (was === undefined) return homes;
  const old = readPage(was, shape);
  const sections = (old.page["sections"] as Section[]).map((s, i) => ({
    id: s.id,
    row: old.where(["sections", i])[1] as number,
  }));
  (old.page["blocks"] as Block[]).forEach((b, i) => {
    const row = old.where(["blocks", i])[1] as number;
    homes.set(b.id, sections.findLast((s) => s.row < row)?.id);
  });
  return homes;
};

/** A schema's problem, as zod gives it. */
interface SchemaIssue {
  readonly code?: string;
  readonly path: readonly PropertyKey[];
  readonly message: string;
  readonly keys?: readonly string[];
}

/** A problem as `path: message`, with the file itself named when there is no path. */
const line = (path: readonly (string | number)[], message: string) =>
  `${path.map(String).join(".") || "the file"}: ${message}`;

/**
 * Every problem of a page, each as `path: message` by where it is in page.yaml: the short form's
 * own, then its kind's schema's. A key the schema doesn't know is named where it is written.
 *
 * @param read The page as {@link readPage} read it.
 * @param issues The kind's schema's problems with the model.
 */
export const problemsOf = (read: ReadPage, issues: readonly SchemaIssue[] = []): string[] => {
  return [
    ...read.issues.map((i) => line(i.path, i.message)),
    ...issues.flatMap((i) =>
      i.code === "unrecognized_keys" && i.keys
        ? i.keys.map((key) => line(read.where([...i.path, key]), `"${key}" is not one of its keys`))
        : [line(read.where(i.path), i.message)],
    ),
  ];
};

/** The ways a page's top may be written, for a check that names them. */
export const TOP_WORDS: readonly string[] = LAYOUTS;

/** The Cooklang files a cook row may name. */
export const COOK_WORDS: readonly string[] = COOK_FILES;
