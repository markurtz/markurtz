// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The built site's machine files, with no browser (5 and 6): the sitemap
// lists exactly the indexable pages, and the dev build's lists none; the feeds parse and llms.txt
// links only built pages; every link preview is a built 1200 × 630 image.
// @vitest-environment jsdom
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, test } from "vitest";
import { siteConfig } from "../../src/site.config";
import { builtSite, localPath, sitemapPaths } from "../helpers/site";

const site = builtSite();
const ORIGIN = siteConfig.url.replace(/\/$/, "");

/** The pages a search engine may index: not marked noindex, and not the 404 page. */
const indexable = (): string[] =>
  [...site.pages.values()]
    .filter((p) => p.path !== "404.html")
    .filter(
      (p) =>
        !/noindex/.test(p.doc.querySelector('meta[name="robots"]')?.getAttribute("content") ?? ""),
    )
    .map((p) => p.path)
    .toSorted();

/** An XML file's document, or the parser's complaint. */
const xml = (text: string): Document => {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  const error = doc.querySelector("parsererror");
  if (error) throw new Error(error.textContent ?? "invalid XML");
  return doc;
};

describe("the sitemap", { tags: ["sanity"] }, () => {
  test("lists exactly the indexable pages", () => {
    expect(sitemapPaths(site, ORIGIN).toSorted()).toEqual(indexable());
  });

  test("is empty in the dev build, which no search engine should index", () => {
    const dev = builtSite("dev");
    expect(xml(dev.text("sitemap.xml")).querySelectorAll("url")).toHaveLength(0);
    expect(dev.text("robots.txt")).toMatch(/Disallow: \//);
    // Every page of it says so too.
    for (const page of dev.pages.values()) {
      expect(page.doc.querySelector('meta[name="robots"]')?.getAttribute("content")).toMatch(
        /noindex/,
      );
    }
  });
});

describe("the feeds and llms.txt", { tags: ["sanity"] }, () => {
  test.each(["blog/feed.xml", "blog/atom.xml"])(
    "%s is well-formed XML with the site's address",
    (file) => {
      const doc = xml(site.text(file));
      expect(doc.documentElement.textContent).toContain(ORIGIN);
    },
  );

  test("the JSON feed parses and names the version", () => {
    const feed = JSON.parse(site.text("blog/feed.json")) as {
      version: string;
      home_page_url: string;
    };
    expect(feed.version).toMatch(/^https:\/\/jsonfeed\.org\/version\/1/);
    expect(feed.home_page_url.startsWith(ORIGIN)).toBe(true);
  });

  test("llms.txt links only pages the build has", () => {
    const links = [...site.text("llms.txt").matchAll(/\]\((https:[^)\s]+)\)/g)].map(
      (m) => m[1] as string,
    );
    expect(links.length).toBeGreaterThan(10);
    const missing = links
      .filter((href) => href.startsWith(ORIGIN))
      .map((href) => href.slice(ORIGIN.length + 1))
      .filter((path) => !site.has(path));
    expect(missing).toEqual([]);
  });
});

describe("the site address", { tags: ["sanity"] }, () => {
  test("feed entries, sitemap URLs and llms.txt links start with it", () => {
    const addresses = [
      ...site.text("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g),
      ...site.text("blog/feed.xml").matchAll(/<link>([^<]+)<\/link>/g),
      ...site.text("blog/atom.xml").matchAll(/<link[^>]* href="([^"]+)"/g),
      ...site.text("llms.txt").matchAll(/\]\((https?:[^)\s]+)\)/g),
    ].map((m) => m[1] as string);
    const feed = JSON.parse(site.text("blog/feed.json")) as {
      items: { url?: string; id: string }[];
    };
    // Posts published elsewhere link out; every address of the site's own is under its address.
    const own = [...addresses, ...feed.items.map((i) => i.id)].filter((a) =>
      /markurtz/.test(new URL(a).host),
    );
    expect(own.length).toBeGreaterThan(20);
    expect(own.filter((a) => !a.startsWith(siteConfig.url))).toEqual([]);
  });
});

describe("link previews", { tags: ["sanity"] }, () => {
  const images = [
    ...new Set(
      [...site.pages.values()].flatMap((p) =>
        [...p.doc.querySelectorAll('meta[property="og:image"]')].map(
          (m) => m.getAttribute("content") ?? "",
        ),
      ),
    ),
  ].toSorted();

  test.each(images)("%s is a built 1200 × 630 image", async (url) => {
    expect(url.startsWith(`${ORIGIN}/`)).toBe(true);
    const path = localPath(site, "", url.slice(ORIGIN.length)) as string;
    expect(site.has(path)).toBe(true);
    const meta = await sharp(join(site.dir, path)).metadata();
    expect([meta.width, meta.height]).toEqual([1200, 630]);
    expect(["jpeg", "png"]).toContain(meta.format);
  });
});
