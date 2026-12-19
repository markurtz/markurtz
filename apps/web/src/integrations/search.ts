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

/**
 * An attribute's text as written, from its escaped HTML: "Alex&#39;s" is "Alex's", so the index
 * holds and shows the tag's own name.
 */
export const unescapeAttr = (text: string): string =>
  text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] !== "#") return NAMED[ref.toLowerCase()] ?? whole;
    const code =
      ref[1]?.toLowerCase() === "x" ? Number.parseInt(ref.slice(2), 16) : Number(ref.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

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
        const added = await index.addDirectory({ path: out });
        if (added.errors.length > 0) throw new Error(`Pagefind: ${added.errors.join("; ")}`);
        pages = added.page_count;
        // Each tag Studio's filter offers is a result of its own, opening that filter. Studio's
        // page lists them and their heading (src/pages/studio/index.astro), so the index reads
        // them from there.
        const studio = await readFile(`${out}studio/index.html`, "utf8");
        const heading = unescapeAttr(/data-tag-heading="([^"]*)"/.exec(studio)?.[1] ?? "{tag}");
        await Promise.all(
          [...studio.matchAll(/data-tag="([^"]+)" data-name="([^"]+)"/g)].map(
            // Both groups always match.
            (m) => {
              const [, value, escaped] = m as unknown as [string, string, string];
              const name = unescapeAttr(escaped);
              const title = heading.replace("{tag}", name);
              return index.addCustomRecord({
                url: `/studio/?tag=${value}`,
                content: `${title}. ${name}`,
                language: "en",
                meta: { title, section: "studio" },
              });
            },
          ),
        );
        await index.writeFiles({ outputPath: `${out}pagefind` });
      } finally {
        await pagefind.close();
      }
      // The pop-up is the site's own, so Pagefind's ready-made ones are not shipped.
      const files = await readdir(`${out}pagefind`);
      await Promise.all(
        files
          .filter((file) => /-ui\.(?:css|js)$|^pagefind-highlight\.js$/.test(file))
          .map((file) => rm(`${out}pagefind/${file}`)),
      );
      logger.info(`search index: ${String(pages)} pages`);
    },
  },
});
