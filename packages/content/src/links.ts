// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The links in a page's words, read one way: Markdown's `[words](address)`, a reference's
 * definition, an autolink (`<https://…>`) and HTML's `href`, quoted or not. The build's link
 * check and the pointer map (Rename, Delete, Used by) both read links here, so a link one of them
 * sees is a link the other sees. Words inside a code block or a code span are not links: nothing
 * in them is read or changed.
 *
 * @module
 */

/** How a link is written when it isn't a Markdown link of its own. */
export type LinkHow = "reference" | "html" | "auto";

/** One link in some words: its address as written, and how it is written. */
export interface LinkIn {
  readonly written: string;
  readonly how?: LinkHow;
}

/**
 * A Markdown link: `[words](address)` or `[words](address "title")`, its words and its address.
 * Each part is bounded, so a line of many `[` or `](` costs linear time, not quadratic.
 */
export const LINK =
  /\[((?:[^\]\\]|\\.){0,1000})\]\(\s{0,40}(<?)([^)\s>]{1,2000})(>?(?:\s{1,40}(?:"[^"]{0,500}"|'[^']{0,500}'|\([^)]{0,500}\)))?\s{0,40})\)/g;
/** A reference's definition: `[more]: /address`. */
export const REFERENCE = /^( {0,3}\[[^\]]+\]:\s*<?)([^\s>]+)/gm;
/** An HTML link's address in quotes: `href="/address"`. */
export const HREF = /(\bhref\s*=\s*["'])([^"']+)(["'])/gi;
/** An HTML link's address with no quotes: `href=/address`. */
export const HREF_BARE = /(\bhref\s*=\s*)([^\s"'<>=`]+)/gi;
/** An autolink, `<https://…>`, that is not a Markdown link's or a reference's own address. */
export const AUTOLINK = /(?<![(:]\s{0,40})(<)(https?:\/\/[^\s<>]{1,2000})(>)/gi;

/** One stretch of some words: prose, or code that is left as written. */
interface Part {
  readonly text: string;
  readonly code: boolean;
}

/** A line that opens or closes a fenced code block: three or more backticks or tildes. */
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** A stretch of lines with its code spans set apart: each run of backticks closed by one as long. */
const spansIn = (text: string): Part[] => {
  const runs = [...text.matchAll(/`+/g)].map((m) => ({ at: m.index, size: m[0].length }));
  // Each length's runs in order, so finding a run's close never looks at a run twice.
  const bySize = new Map<number, number[]>();
  runs.forEach((run, n) => {
    const same = bySize.get(run.size) ?? [];
    same.push(n);
    bySize.set(run.size, same);
  });
  const next = new Map<number, number>();
  const parts: Part[] = [];
  let from = 0;
  for (let n = 0; n < runs.length; n += 1) {
    const open = runs[n] as (typeof runs)[number];
    const same = bySize.get(open.size) as number[];
    let k = next.get(open.size) ?? 0;
    while (k < same.length && (same[k] as number) <= n) k += 1;
    next.set(open.size, k);
    const closeAt = same[k];
    if (closeAt === undefined) continue;
    const close = runs[closeAt] as (typeof runs)[number];
    parts.push({ text: text.slice(from, open.at), code: false });
    parts.push({ text: text.slice(open.at, close.at + close.size), code: true });
    from = close.at + close.size;
    n = closeAt;
  }
  parts.push({ text: text.slice(from), code: false });
  return parts.filter((p) => p.text !== "");
};

/** Some words as prose and code, in order: fenced blocks and code spans are the code. */
const partsOf = (words: string): Part[] => {
  const parts: Part[] = [];
  let prose = "";
  let code = "";
  let fence: string | undefined;
  for (const line of words.split(/(?<=\n)/)) {
    const mark = FENCE.exec(line)?.[1];
    if (fence === undefined && mark !== undefined) {
      for (const part of spansIn(prose)) parts.push(part);
      prose = "";
      fence = mark;
      code = line;
    } else if (fence !== undefined) {
      code += line;
      // A fence closes on a line of its own mark, at least as long, and nothing else.
      const closes =
        mark !== undefined &&
        mark[0] === fence[0] &&
        mark.length >= fence.length &&
        line.trim() === mark;
      if (closes) {
        parts.push({ text: code, code: true });
        fence = undefined;
      }
    } else prose += line;
  }
  // A fence left open runs to the end, as Markdown reads it.
  if (fence !== undefined) parts.push({ text: code, code: true });
  for (const part of spansIn(prose)) parts.push(part);
  return parts;
};

/** Some words with their prose changed and their code left as written. */
export const inProse = (words: string, change: (prose: string) => string): string =>
  partsOf(words)
    .map((p) => (p.code ? p.text : change(p.text)))
    .join("");

/** What one pattern finds in a stretch of prose: the address in its numbered group. */
const found = (text: string, pattern: RegExp, group: number, how?: LinkIn["how"]): LinkIn[] =>
  Array.from(text.matchAll(pattern), (m) => {
    const written = m[group] as string;
    return how === undefined ? { written } : { written, how };
  });

/** Every link in some words, as written, wherever it goes. */
export const allLinksIn = (words: string): LinkIn[] =>
  partsOf(words)
    .filter((p) => !p.code)
    .flatMap(({ text }) =>
      [
        found(text, LINK, 3),
        found(text, REFERENCE, 2, "reference"),
        found(text, HREF, 2, "html"),
        found(text, HREF_BARE, 2, "html"),
        found(text, AUTOLINK, 2, "auto"),
      ].flat(),
    );

/** The site's own hosts, and the dev site's, which no page links to. */
const SITE_HOSTS = new Set(["markurtz.com", "www.markurtz.com"]);
const DEV_HOST = "dev.markurtz.com";

/**
 * An http(s) or `//` address's host as a browser reads it: lower case, with no login, port or trailing dot,
 * so `https://x@MARKURTZ.com.:443/` is markurtz.com. Undefined for a link with no host.
 */
const hostOf = (href: string): string | undefined => {
  if (!/^(?:https?:)?\/\//i.test(href)) return undefined;
  try {
    return new URL(href, "https://base.invalid").hostname.replace(/\.$/, "");
  } catch {
    return undefined;
  }
};

/**
 * A link to this site split in two: what comes before its path (empty for a link from the root, or
 * the site's own `https://markurtz.com`) and its path from `/`, with any `?query` or `#part`
 * after it (`https://markurtz.com?x=1` is the root, `/?x=1`). Undefined for any other link.
 */
export const siteSplit = (href: string): readonly [origin: string, path: string] | undefined => {
  if (href.startsWith("/") && !href.startsWith("//")) return ["", href];
  const host = hostOf(href);
  if (host === undefined || !SITE_HOSTS.has(host)) return undefined;
  // A link with a host starts with `//` or a scheme and `//`: its origin runs to the first `/`, `?`
  // or `#` after that.
  const after = href.indexOf("//") + 2;
  const rest = href.slice(after).search(/[/?#]/);
  const cut = rest < 0 ? href.length : after + rest;
  const path = href.slice(cut);
  return [href.slice(0, cut), path.startsWith("/") ? path : `/${path}`];
};

/** Whether a link goes to the dev site. */
export const isDevSite = (href: string): boolean => hostOf(href) === DEV_HOST;

/** An address's page, from the root: without the site's full address, its `#part` or `?query`. */
export const pageOf = (written: string): string =>
  (siteSplit(written)?.[1] ?? written).split(/[#?]/)[0] as string;

/** A path without slashes at either end, trimmed without a regular expression. */
const trimSlashes = (path: string): string => {
  let start = 0;
  let end = path.length;
  while (start < end && path[start] === "/") start += 1;
  while (end > start && path[end - 1] === "/") end -= 1;
  return path.slice(start, end);
};

/**
 * A link's page on this site, without slashes at either end; undefined for any other link. A
 * link from the root (`/studio/…`) and one with the site's full address both count.
 */
export const sitePath = (href: string): string | undefined =>
  siteSplit(href) === undefined ? undefined : trimSlashes(pageOf(href));
