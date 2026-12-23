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

import { siteSplit } from "./checks.ts";
import { ADDRESS_LISTS, addressOf, folderOf } from "./kinds.ts";

/** How a page names another. */
export type PointerForm = "card" | "list" | "link" | "cook";

/** A link that isn't written `[words](address)`: a reference's definition, or HTML. */
export type LinkHow = "reference" | "html";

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
   * For a link that isn't a Markdown link of its own: a reference's definition or HTML's `href`.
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
 * A Markdown link: `[words](address)` or `[words](address "title")`, its words and its address.
 * Each part is bounded, so a line of many `[` or `](` costs linear time, not quadratic.
 */
const LINK =
  /\[((?:[^\]\\]|\\.){0,1000})\]\(\s{0,40}(<?)([^)\s>]{1,2000})(>?(?:\s{1,40}(?:"[^"]{0,500}"|'[^']{0,500}'|\([^)]{0,500}\)))?\s{0,40})\)/g;
/** A reference's definition: `[more]: /address`. */
const REFERENCE = /^( {0,3}\[[^\]]+\]:\s*<?)([^\s>]+)/gm;
/** An HTML link's address: `href="/address"`. */
const HREF = /(\bhref\s*=\s*["'])([^"']+)(["'])/gi;

/**
 * A recipe named in Cooklang: `@./slug` with any of Cooklang's marks between them (`@?./slug` is
 * optional), followed by its amount in braces. Marks and amount are bounded, so a long run of them
 * costs linear time, not quadratic.
 */
const COOK = /@([@&?+-]{0,8})\.\/([a-z0-9]+(?:-[a-z0-9]+)*)\{([^}]{0,200})\}/g;

/** An address's page, from the root: without the site's full address, its `#part` or `?query`. */
const pageOf = (written: string): string =>
  (siteSplit(written)?.[1] ?? written).split(/[#?]/)[0] as string;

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

/** One link to a page of the site in some words: its address as written, and how it is written. */
export interface LinkIn {
  readonly written: string;
  readonly how?: LinkHow;
}

/** Every link to a page of the site in some words, as written: Markdown's, references' and HTML's. */
export const linksIn = (words: string): LinkIn[] =>
  [
    ...[...words.matchAll(LINK)].map((m) => ({ written: m[3] as string })),
    ...[...words.matchAll(REFERENCE)].map((m) => ({
      written: m[2] as string,
      how: "reference" as const,
    })),
    ...[...words.matchAll(HREF)].map((m) => ({ written: m[2] as string, how: "html" as const })),
  ].filter((l) => siteSplit(l.written) !== undefined);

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
      const folder = `${base}/${m[2] as string}`;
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

/** Whether an address, as written, starts with a name of the folder, followed by nothing more of a slug. */
const startOf = (written: string, folder: string): string | undefined =>
  namesOf(folder).find(
    (name) =>
      written === name ||
      (written.startsWith(name) && ["/", "#", "?"].includes(written[name.length] as string)),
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
export const moveLinks = (words: string, was: string, now: string): string =>
  words
    .replace(
      LINK,
      (_whole, text: string, lt: string, written: string, rest: string) =>
        `[${text}](${lt}${movedAddress(written, was, now) ?? written}${rest})`,
    )
    .replace(
      REFERENCE,
      (_whole, lead: string, written: string) =>
        `${lead}${movedAddress(written, was, now) ?? written}`,
    )
    .replace(
      HREF,
      (_whole, lead: string, written: string, end: string) =>
        `${lead}${movedAddress(written, was, now) ?? written}${end}`,
    );

/**
 * Some words with every Markdown link to one folder taken out, leaving the link's words. A
 * reference's definition and HTML are left as written: there is no one way to take them out.
 */
export const dropLinks = (words: string, folder: string): string =>
  words.replace(LINK, (whole, text: string, _lt: string, written: string) =>
    startOf(pageOf(written), folder) === undefined || siteSplit(written) === undefined
      ? whole
      : text,
  );

/** A Cooklang file's front matter, between its two `---` lines. */
const FRONT = /^---\n([\s\S]*?)\n---(?=\n|$)/;

/** The front matter keys whose keys are ingredients: a swap's and a weight's. */
const BY_INGREDIENT = new Set(["swaps", "weights"]);

/** An ingredient's name as a front matter key: plain, or quoted where YAML needs it. */
const keyOf = (name: string): string =>
  /^[a-z0-9][a-z0-9 -]*$/i.test(name) ? name : JSON.stringify(name);

/** Cooklang whose front matter names one ingredient by another name, under swaps and weights. */
const renameIngredient = (text: string, was: string, now: string): string => {
  const front = FRONT.exec(text);
  if (!front) return text;
  let under: string | undefined;
  let indent: string | undefined;
  const lines = (front[1] as string).split("\n").map((line) => {
    const top = /^([^\s#][^:]*):/.exec(line);
    if (top) {
      under = top[1];
      indent = undefined;
      return line;
    }
    if (under === undefined || !BY_INGREDIENT.has(under)) return line;
    const child = /^(\s+)(["']?)([^"':#]+)\2:(.*)$/.exec(line);
    if (!child) return line;
    // Only the block's own keys: one indent in, not a swap's `use:` under them.
    indent ??= child[1];
    if (child[1] !== indent || child[3] !== was) return line;
    return `${child[1]}${keyOf(now)}:${child[4] as string}`;
  });
  return `---\n${lines.join("\n")}\n---${text.slice(front[0].length)}`;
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
