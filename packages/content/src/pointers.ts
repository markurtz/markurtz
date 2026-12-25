// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The pointer map: every place one page names another. Rename, Delete and Used by all read it, so
 * a page is found, moved or taken off in the same places. A page names another
 *
 * - as a hand-picked card: an item of a `cards` row's list, written `/address` or
 *   `/address: words`, in a block list or a flow list (`[/, /studio]`);
 * - in a list of addresses under facts: a role's `built`, an experiment's `related` (each key a
 *   kind gives a list of addresses);
 * - as a link in any words: `[More software](/professional/software)` (with a title after it or
 *   not), a reference `[more]: /professional/software`, or HTML's `href="/professional/software"`;
 *   in a `more`, a summary, a caption or a fact; from the root or with the site's full address;
 *   with or without a `#part` or a picture's number after it;
 * - in a Cooklang file, as another recipe: `@./slug{}` names the page beside it, with any of
 *   Cooklang's marks before it (`@?./slug{}` is an optional one), and its front matter's `swaps`
 *   and `weights` name it by its slug.
 *
 * An address may be written as the page's address or as its folder (a hosted post's folder keeps
 * its month: `/blog/posts/2023-03-a-post` and `/blog/a-post` are the same page). These functions
 * read and change words only: the Site manager reads the files and writes them back.
 *
 * @module
 */

import {
  allLinksIn,
  AUTOLINK,
  HREF,
  HREF_BARE,
  inProse,
  LINK,
  pageOf,
  REFERENCE,
  siteSplit,
  type LinkHow,
  type LinkIn,
} from "./links.ts";
import { ADDRESS_LISTS, addressOf, folderOf } from "./kinds.ts";

/** How a page names another. */
export type PointerForm = "card" | "list" | "link" | "cook";

export type { LinkHow, LinkIn };

/** One place a page names another. */
export interface Pointer {
  /** The folder of the page that names it, inside the content folder (`` for Home). */
  readonly from: string;
  /** The file it is written in, inside the page's folder: `page.yaml` or a `.cook` file. */
  readonly file: string;
  readonly form: PointerForm;
  /**
   * Where in page.yaml: the path of the string (a card's item, a list's item, the words holding a
   * link). Empty for a Cooklang file.
   */
  readonly path: readonly (string | number)[];
  /** For a card written `/address: words`, the address is the item's key, not its value. */
  readonly key?: true;
  /**
   * For a link that isn't a Markdown link of its own: a reference's definition, an autolink or
   * HTML's `href`.
   * It moves with a rename like any link; a delete leaves it as written, to change by hand.
   */
  readonly how?: LinkHow;
  /** The address as written: `/professional/software/guidellm`, `/toolkit#photography`, `./rolls`. */
  readonly written: string;
  /** The folder it names, when there is one. */
  readonly to: string | undefined;
  /** Its place on the page, in words: the section it sits under, or the key it is in. */
  readonly where: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * A recipe named in Cooklang: `@./slug` with any of Cooklang's marks between them (`@?./slug` is
 * optional), followed by its amount in braces. Marks and amount are bounded, so a long run of them
 * costs linear time, not quadratic.
 */
const COOK = /@([@&?+-]{0,8})\.\/([a-z0-9]+(?:-[a-z0-9]+)*)\{([^}]{0,200})\}/g;

/** The folder an address names, among the folders there are. */
export const pointedAt = (written: string, folders: readonly string[]): string | undefined =>
  siteSplit(written) === undefined ? undefined : folderOf(pageOf(written), folders);

/** The heading a body row sits under, for where a pointer is. */
const sectionsOf = (body: readonly unknown[]): (string | undefined)[] => {
  let section: string | undefined;
  return body.map((row) => {
    if (isRecord(row) && typeof row["section"] === "string") section = row["section"];
    return section;
  });
};

/** Every link to a page of the site in some words, as written: Markdown's, references', autolinks and HTML's. */
export const linksIn = (words: string): LinkIn[] =>
  allLinksIn(words).filter((l) => siteSplit(l.written) !== undefined);

/**
 * Every place a page names another.
 *
 * @param from The page's folder, inside the content folder.
 * @param page Its page.yaml, as YAML gives it.
 * @param folders Every page folder there is, to tell what each address names.
 * @param cook Its Cooklang files, by name (`recipe.cook`), as written.
 */
export const pointersIn = (
  from: string,
  page: unknown,
  folders: readonly string[],
  cook: Readonly<Record<string, string>> = {},
): Pointer[] => {
  const found: Pointer[] = [];
  const add = (p: Omit<Pointer, "from" | "file" | "to">): void => {
    found.push({ from, file: "page.yaml", ...p, to: pointedAt(p.written, folders) });
  };
  /** Every link in the strings under a value. */
  const words = (value: unknown, path: (string | number)[], where: string): void => {
    if (typeof value === "string") {
      for (const { written, how } of linksIn(value))
        add({ form: "link", path, written, where, ...(how && { how }) });
    } else if (Array.isArray(value)) value.forEach((v, n) => words(v, [...path, n], where));
    else if (isRecord(value))
      for (const [k, v] of Object.entries(value)) words(v, [...path, k], where);
  };
  if (!isRecord(page)) return found;
  for (const [key, value] of Object.entries(page)) {
    if (key === "body" || key === "facts") continue;
    words(value, [key], key);
  }
  const facts = page["facts"];
  if (isRecord(facts))
    for (const [key, value] of Object.entries(facts)) {
      if (ADDRESS_LISTS.has(key) && Array.isArray(value))
        value.forEach((v, n) => {
          if (typeof v === "string")
            add({ form: "list", path: ["facts", key, n], written: v, where: key });
        });
      else words(value, ["facts", key], key);
    }
  const body = Array.isArray(page["body"]) ? page["body"] : [];
  const under = sectionsOf(body);
  body.forEach((row, n) => {
    if (!isRecord(row)) return;
    const where = under[n] ?? "the page's top";
    for (const [key, value] of Object.entries(row)) {
      const path = ["body", n, key];
      if (key === "cards" && Array.isArray(value)) {
        value.forEach((item, i) => {
          if (typeof item === "string" && item.startsWith("/"))
            add({ form: "card", path: [...path, i], written: item, where });
          else if (isRecord(item)) {
            const [address] = Object.keys(item);
            if (address?.startsWith("/"))
              add({ form: "card", path: [...path, i], key: true, written: address, where });
            words(item[address as string], [...path, i, address as string], where);
          }
        });
      } else words(value, path, where);
    }
  });
  const base = from.includes("/") ? from.slice(0, from.lastIndexOf("/")) : "";
  for (const [file, text] of Object.entries(cook))
    for (const m of text.matchAll(COOK)) {
      const folder = base ? `${base}/${m[2] as string}` : (m[2] as string);
      found.push({
        from,
        file,
        form: "cook",
        path: [],
        written: `./${m[2] as string}`,
        to: folders.includes(folder) ? folder : undefined,
        where: file,
      });
    }
  return found;
};

/** The two ways an address names a folder: by its folder, and by the address the site shows. */
const namesOf = (folder: string): string[] => [
  ...new Set([`/${folder}`, addressOf(folder)].toSorted((a, b) => b.length - a.length)),
];

/**
 * What may follow a folder's name in an address that still names the folder: nothing, a closing
 * slash, one picture's number, and a `?query` or `#part` after any of them. A deeper path names
 * another page.
 */
const SAME_PAGE = /^(?:\/\d+)?\/?(?:[#?][\s\S]*)?$/;

/** The name of the folder an address, as written, starts with, when it names that folder's page. */
const startOf = (written: string, folder: string): string | undefined =>
  namesOf(folder).find(
    (name) => written.startsWith(name) && SAME_PAGE.test(written.slice(name.length)),
  );

/**
 * An address moved from one folder to another: the same part and picture number after it, and
 * written the same way (by its folder, or by its address). Undefined when it names another page.
 */
export const movedAddress = (written: string, was: string, now: string): string | undefined => {
  const [origin, path] = siteSplit(written) ?? [];
  if (path === undefined) return undefined;
  const name = startOf(path, was);
  if (name === undefined) return undefined;
  const to = name === `/${was}` ? `/${now}` : addressOf(now);
  return `${origin}${to}${path.slice(name.length)}`;
};

/** Some words with every link to one folder moved to another, however each is written. */
export const moveLinks = (words: string, was: string, now: string): string => {
  const moved = (written: string): string => movedAddress(written, was, now) ?? written;
  /** A link's address moved, between what is written before and after it. */
  const between = (_whole: string, lead: string, written: string, end = ""): string =>
    `${lead}${moved(written)}${end}`;
  return inProse(words, (prose) =>
    prose
      .replace(
        LINK,
        (_whole, text: string, lt: string, written: string, rest: string) =>
          `[${text}](${lt}${moved(written)}${rest})`,
      )
      .replace(REFERENCE, (whole, lead: string, written: string) => between(whole, lead, written))
      .replace(HREF, between)
      .replace(HREF_BARE, (whole, lead: string, written: string) => between(whole, lead, written))
      .replace(AUTOLINK, between),
  );
};

/**
 * Some words with every Markdown link to one folder taken out, leaving the link's words. A
 * picture (`![alt](address)`), a reference's definition, an autolink and HTML are left as
 * written: there is no one way to take them out.
 */
export const dropLinks = (words: string, folder: string): string =>
  inProse(words, (prose) =>
    prose.replace(LINK, (whole, text: string, _lt: string, written: string, _rest, at: number) =>
      prose[at - 1] === "!" ||
      startOf(pageOf(written), folder) === undefined ||
      siteSplit(written) === undefined
        ? whole
        : text,
    ),
  );

/** A Cooklang file's front matter, between its two `---` lines, whichever line ends the file uses. */
const FRONT = /^---\r?\n([\s\S]*?)\r?\n---(?=\r?\n|$)/;

/** The front matter keys whose keys are ingredients: a swap's and a weight's. */
const BY_INGREDIENT = new Set(["swaps", "weights"]);

/** Words YAML reads as something other than text when they stand alone as a key. */
const YAML_WORD = /^(?:true|false|null|yes|no|on|off|~)$/i;

/** An ingredient's name as a front matter key: plain, or quoted where YAML needs it. */
const keyOf = (name: string): string =>
  /^[a-z][a-z0-9 -]*$/i.test(name) && !YAML_WORD.test(name) ? name : JSON.stringify(name);

/**
 * A map written on one line (`{ rolls: 120, "sweet rolls": 90 }`) with one of its own keys
 * renamed: only a key of the map itself, not one of a map inside it or words inside quotes.
 */
const renameInFlow = (flow: string, was: string, now: string): string => {
  let depth = 0;
  let quote: string | undefined;
  let keyAt: number | undefined;
  for (let i = 0; i < flow.length; i += 1) {
    const c = flow[i] as string;
    if (quote !== undefined) {
      if (c === quote) quote = undefined;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    if (c === "{" || c === "[") depth += 1;
    if (c === "}" || c === "]") depth -= 1;
    // A key starts after the map's opening brace or a comma, and ends at its colon.
    if (depth === 1 && (c === "{" || c === ",")) keyAt = i + 1;
    else if (depth === 1 && c === ":" && keyAt !== undefined) {
      const written = flow.slice(keyAt, i);
      const name = written.trim().replace(/^(["'])(.*)\1$/, "$2");
      if (name === was) {
        const lead = written.slice(0, written.length - written.trimStart().length);
        return `${flow.slice(0, keyAt)}${lead}${keyOf(now)}${flow.slice(i)}`;
      }
      keyAt = undefined;
    }
  }
  return flow;
};

/** Cooklang whose front matter names one ingredient by another name, under swaps and weights. */
const renameIngredient = (text: string, was: string, now: string): string => {
  const front = FRONT.exec(text);
  if (!front) return text;
  let under: string | undefined;
  let indent: string | undefined;
  const lines = (front[1] as string).split("\n").map((line) => {
    const top = /^([^\s#][^:]*):(\s*)(\{.*)?/.exec(line);
    if (top) {
      under = top[1];
      indent = undefined;
      // The whole map on the key's own line.
      const flow = top[3];
      if (flow === undefined || !BY_INGREDIENT.has(under as string)) return line;
      return `${line.slice(0, line.length - flow.length)}${renameInFlow(flow, was, now)}`;
    }
    if (under === undefined || !BY_INGREDIENT.has(under)) return line;
    const child = /^(\s+)(["']?)([^"':#]+)\2:(.*)$/.exec(line);
    if (!child) return line;
    // Only the block's own keys: one indent in, not a swap's `use:` under them.
    indent ??= child[1];
    if (child[1] !== indent || child[3] !== was) return line;
    return `${child[1]}${keyOf(now)}:${child[4] as string}`;
  });
  const open = front[0].indexOf("\n") + 1;
  return `${text.slice(0, open)}${lines.join("\n")}${text.slice(open + (front[1] as string).length)}`;
};

/** Cooklang with every use of one recipe moved to its new slug, its front matter's keys too. */
export const moveCook = (text: string, was: string, now: string): string =>
  renameIngredient(
    text.replace(COOK, (whole, marks: string, slug: string, amount: string) =>
      slug === was ? `@${marks}./${now}{${amount}}` : whole,
    ),
    was,
    now,
  );

/**
 * Cooklang with one recipe no longer linked: each use becomes a plain ingredient with the same
 * marks, named as the page showed it (the recipe's title), and its front matter's swaps and
 * weights go by that name.
 */
export const dropCook = (text: string, slug: string, name: string): string =>
  renameIngredient(
    text.replace(COOK, (whole, marks: string, used: string, amount: string) =>
      used === slug ? `@${marks}${name.toLowerCase()}{${amount}}` : whole,
    ),
    slug,
    name.toLowerCase(),
  );
