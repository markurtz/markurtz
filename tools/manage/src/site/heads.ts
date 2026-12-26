// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The panel on a page the site can't draw. A page whose content has a problem, or Astro's own error
 * page, answers 500 with HTML that has no dev toolbar, so the panel can't open on the page that
 * needs it. The dev server's answers pass through here: the toolbar's head (Vite's client, the
 * toolbar's entry and its settings, the page's injected scripts) is kept from the last page the site
 * drew, and put into a failing page that has none. Nothing here is the site's: it works on whatever
 * page the dev server answers.
 *
 * @module
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { PROBLEM_MARK } from "./keys.ts";

/** What marks the toolbar's head in a page: its entry. */
const ENTRY = "dev-toolbar/entrypoint.js";

/** The head's scripts the toolbar and the panel need, each matched whole. */
const NEEDED = [
  /<script type="module" src="\/@vite\/client"><\/script>/,
  /<script type="module" src="[^"]*dev-toolbar\/entrypoint\.js"><\/script>/,
  /<script>window\.__astro_dev_toolbar__ = [\s\S]*?<\/script>/,
  /<script type="module" src="\/@id\/astro:scripts\/page\.js"><\/script>/,
];

/**
 * The toolbar's head from a page the site drew, or undefined when it has none.
 *
 * @param html The page.
 * @param inline The scripts the integration puts in every head, which a failing page lacks too.
 */
export const headOf = (html: string, inline = ""): string | undefined => {
  if (!html.includes(ENTRY)) return undefined;
  const found = NEEDED.map((re) => re.exec(html)?.[0]);
  if (found.some((s) => s === undefined)) return undefined;
  return (inline ? `<script>${inline}</script>` : "") + found.join("");
};

/**
 * A page the site couldn't draw with the toolbar's head put in: before its head's end, or at its
 * start. A failing page (a server error) is marked as failing; a page that only isn't there
 * gets the toolbar with no mark.
 */
export const withHead = (html: string, toolbar: string, failing = true): string => {
  if (html.includes(ENTRY)) return html;
  const head = (failing ? `<meta name="${PROBLEM_MARK}">` : "") + toolbar;
  const end = html.search(/<\/head>/i);
  if (end >= 0) return html.slice(0, end) + head + html.slice(end);
  const open = /<html[^>]*>/i.exec(html);
  if (open) return html.replace(open[0], `${open[0]}<head>${head}</head>`);
  return head + html;
};

/**
 * The headers given to writeHead as names and values: an object's entries, or Node's lists (names
 * and values in turn, or pairs).
 */
const pairsOf = (headers: unknown): [string, unknown][] => {
  if (!headers || typeof headers !== "object") return [];
  if (!Array.isArray(headers)) return Object.entries(headers);
  if (headers.every((h) => Array.isArray(h))) return headers as [string, unknown][];
  const pairs: [string, unknown][] = [];
  for (let i = 0; i + 1 < headers.length; i += 2) pairs.push([String(headers[i]), headers[i + 1]]);
  return pairs;
};

/** A header's value: as written with the status, else as set. */
const valueOf = (res: ServerResponse, name: string, headers?: unknown): unknown =>
  pairsOf(headers).find(([n]) => n.toLowerCase() === name)?.[1] ?? res.getHeader(name);

/**
 * Whether an answer is a page whose text can be read: HTML, and not encoded (a compressed body
 * isn't text).
 */
const isPage = (res: ServerResponse, headers?: unknown): boolean =>
  String(valueOf(res, "content-type", headers) ?? "").startsWith("text/html") &&
  !valueOf(res, "content-encoding", headers);

/**
 * The headers to write with a held page's status: the caller's, in a list of this middleware's
 * own (the caller's is never changed), a name given twice keeping both values, and no length:
 * the page's length is set once its text is final.
 */
const written = (headers: unknown): Record<string, string | string[]> => {
  const out = new Map<string, { name: string; values: string[] }>();
  for (const [name, value] of pairsOf(headers)) {
    const key = name.toLowerCase();
    if (key === "content-length") continue;
    const at = out.get(key) ?? { name, values: [] };
    at.values.push(...[value].flat().map(String));
    out.set(key, at);
  }
  return Object.fromEntries(
    [...out.values()].map((h) => [
      h.name,
      h.values.length === 1 ? (h.values[0] as string) : h.values,
    ]),
  );
};

/**
 * The dev server's middleware that keeps the toolbar's head from each page drawn, and puts it into
 * a failing page that has none.
 *
 * @param inline The scripts the integration puts in every head.
 */
export const headsOf = (
  inline = "",
): ((req: IncomingMessage, res: ServerResponse, next: () => void) => void) => {
  let kept: string | undefined;
  return (req, res, next) => {
    if (req.method !== "GET") {
      next();
      return;
    }
    const writeHead = res.writeHead.bind(res);
    const write = res.write.bind(res);
    const end = res.end.bind(res);
    const chunks: Buffer[] = [];
    let held: boolean | undefined;
    let head: unknown[] | undefined;
    const holds = (headers?: unknown): boolean => {
      held ??= !res.headersSent && isPage(res, headers);
      return held;
    };
    // A page's status and headers wait for its end, when its length is known.
    res.writeHead = ((status: number, ...rest: unknown[]) => {
      const headers = rest.find((r) => typeof r === "object");
      if (!holds(headers)) return writeHead(status, ...(rest as []));
      res.statusCode = status;
      head = rest;
      return res;
    }) as typeof res.writeHead;
    const take = (chunk: unknown, encoding?: unknown): void => {
      if (chunk === undefined || chunk === null || typeof chunk === "function") return;
      const code = (typeof encoding === "string" ? encoding : "utf8") as BufferEncoding;
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string, code));
    };
    res.write = ((chunk: unknown, encoding?: unknown, done?: unknown) => {
      if (!holds()) return write(chunk as never, encoding as never, done as never);
      take(chunk, encoding);
      const call = typeof encoding === "function" ? encoding : done;
      if (typeof call === "function") call();
      return true;
    }) as typeof res.write;
    res.end = ((chunk?: unknown, encoding?: unknown, done?: unknown) => {
      if (!holds()) return end(chunk as never, encoding as never, done as never);
      take(chunk, encoding);
      let html = Buffer.concat(chunks).toString("utf8");
      const status = res.statusCode;
      // Only a page the site drew gives its head; one that isn't there gets it, unmarked.
      if (status >= 200 && status < 300) kept = headOf(html, inline) ?? kept;
      else if (status >= 400 && kept) html = withHead(html, kept, status >= 500);
      const body = Buffer.from(html, "utf8");
      // The length is the final text's, whatever was set or written before.
      res.removeHeader("content-length");
      res.setHeader("content-length", body.length);
      if (head) {
        const message = head.find((r) => typeof r === "string");
        const headers = written(head.find((r) => typeof r === "object"));
        if (typeof message === "string") writeHead(status, message, headers);
        else writeHead(status, headers);
      }
      return end(body, (typeof encoding === "function" ? encoding : done) as never);
    }) as typeof res.end;
    next();
  };
};
