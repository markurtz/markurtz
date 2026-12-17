// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A static site in dist/. WEB_BASE_PATH is the folder it is served from (/markurtz/ on GitHub Pages),
// and siteConfig.url (or SITE_URL for one build) the public address for canonicals and feeds. Pages build their own HTML from
// src/lib; Astro bundles the stylesheet, the fonts and the site script.
import mdx from "@astrojs/mdx";
import { iconGallery, iconSprite } from "@markurtz/icons/integration";
import { defineConfig } from "astro/config";
import { satteri } from "@astrojs/markdown-satteri";
import { MARKDOWN } from "./src/lib/markdown.ts";
import { searchIndex } from "./src/integrations/search.ts";
import { siteConfig } from "./src/site.config.ts";

export default defineConfig({
  site: process.env.SITE_URL || siteConfig.url,
  base: process.env.WEB_BASE_PATH || "/",
  output: "static",
  outDir: "dist",
  trailingSlash: "always",
  build: {
    format: "directory",
    // One cached stylesheet for every page, never inlined, so the CSP needs no style hashes.
    inlineStylesheets: "never",
  },
  // Pages that are folders keep their index.html; static machine files keep their names.
  devToolbar: { enabled: false },
  // English only, at today's addresses; a second language adds a locale and pages under /<lang>/.
  i18n: { defaultLocale: "en", locales: ["en"], routing: { prefixDefaultLocale: false } },
  // MDX for hosted posts; it uses the Markdown processor and plugins below.
  integrations: [mdx(), iconSprite(), iconGallery(), searchIndex()],
  // Page prose and posts keep their words exactly as written: straight quotes stay straight.
  // Code blocks stay plain, styled by the site's CSS: the highlighter's colors are inline
  // style attributes, which the Content-Security-Policy (style-src 'self') refuses.
  markdown: {
    processor: satteri(MARKDOWN),
    syntaxHighlight: false,
  },
  vite: {
    build: {
      // Never inline scripts or fonts as data: URLs, so script-src stays 'self'.
      assetsInlineLimit: 0,
    },
  },
});
