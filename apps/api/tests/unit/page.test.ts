// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The share page's rewriting and its one-line description, with a stand-in for the runtime's
// HTMLRewriter; the integration tests run the real one on the built page.
import { describe, expect, test } from "vitest";
import { describeShare, sharePage } from "../../src/page";
import { SHELL } from "../helpers/fakes";
import { useFakeRewriter } from "../helpers/html-rewriter";

describe("describeShare", { tags: ["sanity"] }, () => {
  test.each([
    [1, 0, false, "1 photo from Alex and Sam"],
    [12, 0, false, "12 photos from Alex and Sam"],
    [1, 1, false, "1 film from Alex and Sam"],
    [3, 3, false, "3 films from Alex and Sam"],
    [12, 2, false, "12 photos and films from Alex and Sam"],
    [12, 2, true, "The whole gallery from Alex and Sam"],
  ])("%i shown, %i of them films, whole: %s → %s", (count, films, whole, text) => {
    expect(describeShare("Alex and Sam", count, films, whole)).toBe(text);
  });
});

const PREVIEW = {
  title: "Alex and Sam",
  description: "2 photos",
  image: "https://markurtz.com/s/t/preview.jpg",
  alt: "A photo from Alex and Sam",
};

const page = async (title = PREVIEW.title) => {
  useFakeRewriter();
  const res = sharePage(
    new Response(SHELL, { headers: { etag: '"x"', "content-length": "9", "x-kept": "1" } }),
    { ...PREVIEW, title },
  );
  return { res, html: await res.text() };
};

describe("sharePage", { tags: ["sanity"] }, () => {
  test("makes links that climb a folder absolute, and leaves text that looks like one", async () => {
    const { html } = await page();
    expect(html).toContain('href="/studio/"');
    expect(html).toContain('href="/_astro/a.css"');
    expect(html).toContain('<p>="../</p>');
  });

  test("replaces the site's preview tags, escaping the title", async () => {
    const { html } = await page('A "B" <C> & D');
    expect(html).not.toContain('content="Site"');
    expect(html.match(/og:title/g)).toHaveLength(1);
    expect(html.match(/twitter:card/g)).toHaveLength(1);
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain("A &quot;B&quot;");
  });

  test("says what its picture is: its kind, its size and what it shows, and whose site this is", async () => {
    useFakeRewriter();
    // The site's own page says these of its own picture, which the share's replaces.
    const shell = SHELL.replace(
      "<head>",
      '<head><meta property="og:type" content="article"><meta property="og:image:width" content="1200"><meta property="og:image:alt" content="The site"><meta property="og:url" content="https://markurtz.com/s/">',
    );
    const html = await sharePage(new Response(shell), { ...PREVIEW, alt: 'A "first" look' }).text();
    for (const tag of [
      '<meta property="og:type" content="website">',
      '<meta property="og:site_name" content="Mark Kurtz">',
      '<meta property="og:image:width" content="600">',
      '<meta property="og:image:height" content="315">',
      '<meta property="og:image:alt" content="A &quot;first&quot; look">',
    ])
      expect(html).toContain(tag);
    expect(html.match(/og:type|og:image:width|og:image:alt/g)).toHaveLength(3);
    // The page's address is its token: no tag repeats it.
    expect(html).not.toContain("og:url");
  });

  test("names the tab and bookmark after the gallery, with the line about its photos", async () => {
    useFakeRewriter();
    const shell = SHELL.replace(
      "<title>Photos</title>",
      '<title>Shared photos · Mark Kurtz</title><meta name="description" content="A private photo gallery.">',
    );
    const res = sharePage(new Response(shell), {
      ...PREVIEW,
      title: "Alex & Sam",
      description: "2 photos from Alex & Sam",
    });
    const html = await res.text();
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html).toContain("<title>Alex &amp; Sam · Mark Kurtz</title>");
    expect(html.match(/name="description"/g)).toHaveLength(1);
    expect(html).toContain('<meta name="description" content="2 photos from Alex &amp; Sam">');
    expect(html).toContain('<meta property="og:image:type" content="image/jpeg">');
  });

  test("sends no referrer and loads no visit counter, whatever the site's page carries", async () => {
    useFakeRewriter();
    const shell = SHELL.replace(
      "<head>",
      '<head><meta name="referrer" content="strict-origin-when-cross-origin"><script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon="{}"></script>',
    );
    const res = sharePage(new Response(shell), PREVIEW);
    const html = await res.text();
    expect(html).toContain('<head><meta name="referrer" content="no-referrer">');
    expect(html.match(/name="referrer"/g)).toHaveLength(1);
    expect(html).not.toContain("data-cf-beacon");
  });

  test("keeps the site's strict CSP for shared links as it was sent, adding none of its own", async () => {
    useFakeRewriter();
    const strict = "default-src 'self'; script-src 'self' 'sha256-x'; object-src 'none'";
    const res = sharePage(
      new Response(SHELL, { headers: { "content-security-policy": strict } }),
      PREVIEW,
    );
    expect(res.headers.get("content-security-policy")).toBe(strict);
    expect(await res.text()).not.toContain("wasm-unsafe-eval");
  });

  test("is never stored, and drops headers that describe the site's own page", async () => {
    const { res } = await page();
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("etag")).toBeNull();
    expect(res.headers.get("content-length")).toBeNull();
    expect(res.headers.get("x-kept")).toBe("1");
  });
});
