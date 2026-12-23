// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The pointer map: every place one page names another. Rename, Delete and Used by all read it, so
 * a page is found, moved or taken off in the same places. A page names another
 *
 * - as a hand-picked card: an item of a `cards` row's list, written `/address` or
 *   `/address: words`, in a block list or a flow list (`[/, /studio]`);
 * - in a list of addresses under facts: a role's `built`, an experiment's `related`;
 * - as a Markdown link in any words: `[More software](/professional/software)`, a `more`, a
 *   summary, a caption, a fact, with or without a `#part` or a picture's number after it;
 * - in a Cooklang file, as another recipe: `@./slug{}` names the page beside it.
 *
 * An address may be written as the page's address or as its folder (a hosted post's folder keeps
 * its month: `/blog/posts/2023-03-a-post` and `/blog/a-post` are the same page). These functions
 * read and change words only: the Site manager reads the files and writes them back.
 *
 * @module
 */

import { addressOf, folderOf } from "./kinds.ts";

/** How a page names another. */
export type PointerForm = "card" | "list" | "link" | "cook";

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
  /** The address as written: `/professional/software/guidellm`, `/toolkit#photography`, `./rolls`. */
  readonly written: string;
  /** The folder it names, when there is one. */
  readonly to: string | undefined;
  /** Its place on the page, in words: the section it sits under, or the key it is in. */
  readonly where: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A Markdown link to a page of the site: `[words](/address)`, its words and its address. */
const LINK = /\[((?:[^\]\\]|\\.)*)\]\((\/[^\s)]*)\)/g;

/** A recipe named in Cooklang: `@./slug` followed by its amount in braces. */
const COOK = /@\.\/([a-z0-9]+(?:-[a-z0-9]+)*)\{([^}]*)\}/g;

/** An address without what follows the page: its `#part` and `?query`. */
const pageOf = (written: string): string => written.split(/[#?]/)[0] as string;

/** The keys under facts whose items are addresses. */
const LIST_KEYS = new Set(["built", "related"]);

/** The folder an address names, among the folders there are. */
export const pointedAt = (written: string, folders: readonly string[]): string | undefined =>
  folderOf(pageOf(written), folders);

/** The heading a body row sits under, for where a pointer is. */
const sectionsOf = (body: readonly unknown[]): (string | undefined)[] => {
  let section: string | undefined;
  return body.map((row) => {
    if (isRecord(row) && typeof row["section"] === "string") section = row["section"];
    return section;
  });
};

/** Every Markdown link to a page in some words, as written. */
export const linksIn = (words: string): string[] =>
  [...words.matchAll(LINK)].map((m) => m[2] as string);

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
      for (const written of linksIn(value)) add({ form: "link", path, written, where });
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
      if (LIST_KEYS.has(key) && Array.isArray(value))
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
      const folder = `${base}/${m[1] as string}`;
      found.push({
        from,
        file,
        form: "cook",
        path: [],
        written: `./${m[1] as string}`,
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
  const name = startOf(written, was);
  if (name === undefined) return undefined;
  const to = name === `/${was}` ? `/${now}` : addressOf(now);
  return to + written.slice(name.length);
};

/** Some words with every link to one folder moved to another. */
export const moveLinks = (words: string, was: string, now: string): string =>
  words.replace(LINK, (whole, text: string, written: string) => {
    const moved = movedAddress(written, was, now);
    return moved === undefined ? whole : `[${text}](${moved})`;
  });

/** Some words with every link to one folder taken out, leaving the link's words. */
export const dropLinks = (words: string, folder: string): string =>
  words.replace(LINK, (whole, text: string, written: string) =>
    startOf(written, folder) === undefined ? whole : text,
  );

/** Cooklang with every use of one recipe moved to its new slug. */
export const moveCook = (text: string, was: string, now: string): string =>
  text.replace(COOK, (whole, slug: string, amount: string) =>
    slug === was ? `@./${now}{${amount}}` : whole,
  );

/**
 * Cooklang with one recipe no longer linked: each use becomes a plain ingredient, named as the
 * page showed it (the recipe's title).
 */
export const dropCook = (text: string, slug: string, name: string): string =>
  text.replace(COOK, (whole, used: string, amount: string) =>
    used === slug ? `@${name.toLowerCase()}{${amount}}` : whole,
  );
