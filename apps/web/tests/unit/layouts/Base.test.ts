// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The document every page shares: the CSP, the canonical or
// noindex, the link previews (a photo, an uploaded film, or the page's banner), the feeds, the theme
// script, Person data on Home, the script strings, and the beacon only in production.
import { createHash } from "node:crypto";
import { describe, expect, test, vi } from "vitest";
import { buildFilm, withMedia } from "../../helpers/builders";
import { renderComponent } from "../../helpers/render";
import { CLIENT_STRINGS_ID } from "../../../src/i18n/ui";
import { THEME_SCRIPT, csp } from "../../../src/lib/layout";
import Base from "../../../src/layouts/Base.astro";

type Head = { head: Document; html: string };

/** Base around an empty page, parsed. */
const base = async (
  props: Record<string, unknown> = {},
  path = "studio/",
  component = Base,
): Promise<Head> => {
  const html = await renderComponent(component, props, path, { default: "<h1>Page</h1>" });
  return { html, head: new DOMParser().parseFromString(html, "text/html") };
};
const meta = (d: Document, prop: string): string | null =>
  d.querySelector(`meta[property="${prop}"], meta[name="${prop}"]`)?.getAttribute("content") ??
  null;

/** Base with the config module changed, imported fresh. */
const baseWith = async (config: Record<string, unknown>): Promise<typeof Base> => {
  vi.resetModules();
  vi.doMock("../../../src/lib/config", async (real) => ({ ...(await real<object>()), ...config }));
  const fresh = (await import("../../../src/layouts/Base.astro")).default;
  vi.doUnmock("../../../src/lib/config");
  return fresh;
};

describe("csp", { tags: ["smoke"] }, () => {
  test("allows the inline theme script by its hash and nothing else inline", () => {
    const hash = createHash("sha256").update(THEME_SCRIPT).digest("base64");
    const policy = csp();
    expect(policy).toContain(`script-src 'self' 'wasm-unsafe-eval' 'sha256-${hash}'`);
    expect(policy).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("frame-src https://www.youtube-nocookie.com");
  });
});

describe("Base", { tags: ["smoke"] }, () => {
  test("the dev server's pages carry no CSP, so Vite's inline styles apply", async () => {
    const { head } = await base({}, "studio/", await baseWith({ DEV_SERVER: true }));
    expect(head.querySelector('meta[http-equiv="Content-Security-Policy"]')).toBeNull();
    expect(head.querySelector('link[rel="canonical"]')).not.toBeNull();
  });

  test("a page from the route table gets the CSP, its canonical, its banner preview and the theme script", async () => {
    const { head, html } = await base();
    expect(
      head.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute("content"),
    ).toBe(csp());
    expect(head.querySelector('link[rel="canonical"]')?.getAttribute("href")).toMatch(
      /\/studio\/$/,
    );
    expect(meta(head, "og:title")).toBe("Studio");
    expect(meta(head, "og:type")).toBe("website");
    expect(meta(head, "og:image")).toMatch(/\/og\/studio\.png$/);
    expect(meta(head, "og:image:type")).toBe("image/png");
    expect(meta(head, "og:image:alt")).toBe("Mark Kurtz: Studio");
    expect(html).toContain(THEME_SCRIPT);
    expect(head.querySelector('script[type="application/ld+json"]')).toBeNull();
    // One feed: the blog's RSS.
    expect(
      [...head.querySelectorAll('link[rel="alternate"]')].map((l) => l.getAttribute("type")),
    ).toEqual(["application/rss+xml"]);
    expect(JSON.parse(head.getElementById(CLIENT_STRINGS_ID)?.textContent ?? "")).toHaveProperty(
      "copy.done",
    );
    expect(head.querySelector("base")).toBeNull();
  });

  test.each(["studio/clients/", "s/"])(
    "%s, a private page, gets the strict CSP with no WebAssembly",
    async (path) => {
      const { head } = await base({}, path);
      const policy =
        head.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute("content") ??
        "";
      expect(policy).toBe(csp("private"));
      expect(policy).not.toContain("wasm-unsafe-eval");
    },
  );

  test("a post hosted here is an article; its banner preview names it", async () => {
    const { head } = await base({ title: "A ⟦post⟧", article: true }, "blog/a-post/");
    expect(meta(head, "og:type")).toBe("article");
    expect(meta(head, "og:image:alt")).toBe("Mark Kurtz: A post");
  });

  test.each(["blog/explainers/", "blog/notes/"])(
    "the list page %s, one folder under Blog, is the website's and not an article",
    async (path) => {
      const { head } = await base({ title: "A list" }, path);
      expect(meta(head, "og:type")).toBe("website");
    },
  );

  test.each([
    ["a 4K film", { width: 3840, height: 2160 }, ["1920", "1080"]],
    ["an upright film", { width: 1080, height: 1920 }, ["1080", "1920"]],
    ["a wide film", { width: 2560, height: 1080 }, ["2560", "1080"]],
  ])("%s states the size of the copy its preview plays", async (_name, size, [width, height]) => {
    const film = buildFilm({ key: `studio/an-album/${size.width}`, ...size });
    withMedia({ films: [film] });
    const { head } = await base({ title: "Film", film: { key: film.key } }, "studio/a/film/");
    expect(meta(head, "og:video:width")).toBe(width);
    expect(meta(head, "og:video:height")).toBe(height);
  });

  test("Home is a website with the site's name and Person data", async () => {
    const { head } = await base({}, "");
    expect(meta(head, "og:type")).toBe("website");
    expect(meta(head, "og:image:alt")).toBe("Mark Kurtz");
    expect(head.title).toBe("Mark Kurtz");
    expect(head.querySelector('script[type="application/ld+json"]')?.textContent).toContain(
      '"Person"',
    );
  });

  test("a page with its own head: noindex with no canonical, no base, the site's description", async () => {
    const { head } = await base({ title: "Lost ⟦page⟧", noindex: true }, "404/");
    expect(head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex");
    expect(head.querySelector('link[rel="canonical"]')).toBeNull();
    expect(head.querySelector("base")).toBeNull();
    expect(head.title).toBe("Lost page · Mark Kurtz");
    expect(meta(head, "description")).toBeTruthy();
  });

  test("a film page previews its poster and adds the video; a photo page previews its photo", async () => {
    withMedia({ films: [buildFilm()] });
    const { head } = await base(
      {
        title: "Photo",
        image: "studio/albums/antarctica/01",
        imageAlt: "Ice",
        film: { key: buildFilm().key },
      },
      "studio/a/1/",
    );
    expect(meta(head, "og:image")).toMatch(/\/media\/og\/studio-an-album-film-poster\.jpg$/);
    expect(meta(head, "og:image:type")).toBe("image/jpeg");
    expect(meta(head, "og:image:alt")).toBe("Ice");
    expect(meta(head, "og:video")).toMatch(/\.mp4$/);
    const plain = await base({ title: "Pic", image: "studio/albums/antarctica/01" }, "studio/a/2/");
    expect(meta(plain.head, "og:image")).toMatch(/\/media\/og\/studio-albums-antarctica-01\.jpg$/);
    expect(meta(plain.head, "og:image:alt")).toBe("Pic");
    expect(meta(plain.head, "og:video")).toBeNull();
  });

  test("a film still to come has no video in its preview", async () => {
    withMedia({ films: [buildFilm({ key: "studio/albums/an-album/film", placeholder: true })] });
    const { head } = await base(
      { title: "Film", film: { key: "studio/albums/an-album/film" } },
      "studio/a/film/",
    );
    expect(meta(head, "og:video")).toBeNull();
  });

  test("a preview build keeps every page out of search", async () => {
    const { head } = await base({}, "studio/", await baseWith({ PREVIEW_BUILD: true }));
    expect(head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex");
  });

  test("the production build loads the beacon with its token", async () => {
    const token = "ffffffffffffffffffffffffffffffff";
    const { head } = await base({}, "studio/", await baseWith({ ANALYTICS_TOKEN: token }));
    const beacon = head.querySelector("script[data-cf-beacon]");
    expect(JSON.parse(beacon?.getAttribute("data-cf-beacon") ?? "")).toEqual({ token });
    expect(head.querySelector('meta[name="referrer"]')?.getAttribute("content")).toBe(
      "strict-origin-when-cross-origin",
    );
  });

  // A private page's address can hold a live link (/s/<token>): it never leaves in a referrer or
  // a page count.
  test.each(["studio/clients/", "s/"])(
    "the private page %s sends no referrer and loads no beacon",
    async (path) => {
      const token = "ffffffffffffffffffffffffffffffff";
      const { head } = await base({}, path, await baseWith({ ANALYTICS_TOKEN: token }));
      expect(head.querySelector("script[data-cf-beacon]")).toBeNull();
      expect(head.querySelector('meta[name="referrer"]')?.getAttribute("content")).toBe(
        "no-referrer",
      );
    },
  );
});
