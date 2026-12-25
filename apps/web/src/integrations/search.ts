// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The site search index: after the build, Pagefind reads the built pages and writes the pieces the
 * search pop-up fetches into `dist/pagefind/`. Only a page's main content marked
 * `data-pagefind-body` is read, so private, empty and per-photo pages stay out (src/lib/search.ts).
 *
 * @module
 */

import type { AstroIntegration } from "astro";
import { readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as pagefind from "pagefind";

/** Named entities an attribute can hold once Astro escapes it. */
const NAMED: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

/** Whether a code point is one a string can hold on its own: not zero, not half of a surrogate pair. */
const isScalar = (code: number): boolean =>
  code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);

/**
 * An attribute's text as written, from its escaped HTML: "Alex&#39;s" is "Alex's", so the index
 * holds and shows the tag's own name.
 */
export const unescapeAttr = (text: string): string =>
  text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] !== "#") return NAMED[ref.toLowerCase()] ?? whole;
    const code =
      ref[1]?.toLowerCase() === "x" ? Number.parseInt(ref.slice(2), 16) : Number(ref.slice(1));
    return isScalar(code) ? String.fromCodePoint(code) : whole;
  });

/** One attribute's value in a tag's HTML, as written there, or nothing. */
const attrOf = (tag: string, name: string): string | undefined =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/**
 * The tags Studio's page offers, from its built HTML: each element that carries `data-tag` and
 * `data-name`, in any order and with anything between them.
 *
 * @param html Studio's page.
 * @returns Each tag's value and name, as written.
 * @throws When the page has its tag results and none can be read, so a change to its markup stops
 *   the build rather than dropping every tag from the search.
 */
export const studioTags = (html: string): { value: string; name: string }[] => {
  const tags = [...html.matchAll(/<[^<>]*\sdata-tag="[^"]+"[^<>]*>/g)].flatMap(([tag]) => {
    const value = attrOf(tag, "data-tag");
    const name = attrOf(tag, "data-name");
    return value && name ? [{ value: unescapeAttr(value), name: unescapeAttr(name) }] : [];
  });
  if (tags.length === 0 && /\sdata-tag-results[\s=>]/.test(html))
    throw new Error("search index: Studio's page has tag results, but none could be read from it");
  return tags;
};

/** Stops the build when a step of Pagefind's reports errors. */
const check = <T extends { errors: string[] }>(done: T): T => {
  if (done.errors.length > 0) throw new Error(`Pagefind: ${done.errors.join("; ")}`);
  return done;
};

/** The integration that writes the index once the site is built. */
export const searchIndex = (): AstroIntegration => ({
  name: "search-index",
  hooks: {
    "astro:build:done": async ({ dir, logger }) => {
      const out = fileURLToPath(dir);
      // Pagefind runs as a process of its own, which a failed step must stop too.
      let pages = 0;
      try {
        const { index } = await pagefind.createIndex({ forceLanguage: "en" });
        if (!index) throw new Error("Pagefind could not start");
        pages = check(await index.addDirectory({ path: out })).page_count;
        // Each tag Studio's filter offers is a result of its own, opening that filter. Studio's
        // page lists them and their heading (src/pages/studio/index.astro), so the index reads
        // them from there.
        const studio = await readFile(join(out, "studio", "index.html"), "utf8");
        const heading = unescapeAttr(/data-tag-heading="([^"]*)"/.exec(studio)?.[1] ?? "{tag}");
        await Promise.all(
          studioTags(studio).map(async ({ value, name }) => {
            // A function, so a name with a dollar sign is placed as written.
            const title = heading.replace("{tag}", () => name);
            check(
              await index.addCustomRecord({
                url: `/studio/?tag=${encodeURIComponent(value)}`,
                content: `${title}. ${name}`,
                language: "en",
                meta: { title, section: "studio" },
              }),
            );
          }),
        );
        check(await index.writeFiles({ outputPath: join(out, "pagefind") }));
      } finally {
        await pagefind.close();
      }
      // The pop-up is the site's own, so Pagefind's ready-made ones are not shipped.
      const shipped = join(out, "pagefind");
      const files = await readdir(shipped);
      await Promise.all(
        files
          .filter((file) => /-ui\.(?:css|js)$|^pagefind-highlight\.js$/.test(file))
          .map((file) => rm(join(shipped, file))),
      );
      logger.info(`search index: ${String(pages)} pages`);
    },
  },
});
