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
    [1, false, "1 photo from Alex and Sam"],
    [12, false, "12 photos from Alex and Sam"],
    [12, true, "The whole gallery from Alex and Sam"],
  ])("%i photos, whole: %s → %s", (count, whole, text) => {
    expect(describeShare("Alex and Sam", count, whole)).toBe(text);
  });
});

const page = async (title = "Alex and Sam") => {
  useFakeRewriter();
  const res = sharePage(
    new Response(SHELL, { headers: { etag: '"x"', "content-length": "9", "x-kept": "1" } }),
    { title, description: "2 photos", image: "https://markurtz.com/s/t/preview.jpg" },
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

  test("names the tab and bookmark after the gallery, with the line about its photos", async () => {
    useFakeRewriter();
    const shell = SHELL.replace(
      "<title>Photos</title>",
      '<title>Shared photos · Mark Kurtz</title><meta name="description" content="A private photo gallery.">',
    );
    const res = sharePage(new Response(shell), {
      title: "Alex & Sam",
      description: "2 photos from Alex & Sam",
      image: "https://markurtz.com/s/t/preview.jpg",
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
    const res = sharePage(new Response(shell), {
      title: "Alex and Sam",
      description: "2 photos",
      image: "https://markurtz.com/s/t/preview.jpg",
    });
    const html = await res.text();
    expect(html).toContain('<head><meta name="referrer" content="no-referrer">');
    expect(html.match(/name="referrer"/g)).toHaveLength(1);
    expect(html).not.toContain("data-cf-beacon");
  });

  test("keeps the site's strict CSP for shared links as it was sent, adding none of its own", async () => {
    useFakeRewriter();
    const strict = "default-src 'self'; script-src 'self' 'sha256-x'; object-src 'none'";
    const res = sharePage(new Response(SHELL, { headers: { "content-security-policy": strict } }), {
      title: "Alex and Sam",
      description: "2 photos",
      image: "https://markurtz.com/s/t/preview.jpg",
    });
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
