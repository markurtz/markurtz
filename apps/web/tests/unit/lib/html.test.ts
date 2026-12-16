// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The text helpers (escaping and slugs as properties), image and film addresses,
// and each page's relative links.
import * as fc from "fast-check";
import { describe, expect, onTestFinished, test } from "vitest";
import { MEDIA_BASE } from "../../../src/lib/config";
import {
  dims,
  esc,
  heldHtml,
  heldText,
  imgAttrs,
  longDate,
  posterFilm,
  posterKey,
  repoPhoto,
  month,
  pageContext,
  plain,
  slug,
  t,
} from "../../../src/lib/html";
import { markHeld } from "../../../src/lib/held";
import { YT_THUMB_SIZE } from "../../../src/lib/youtube";
import { content, imageByKey } from "../../../src/lib/content";
import { localPhoto } from "../../../src/lib/assets";
import { buildFilm, withMedia } from "../../helpers/builders";

/** A real photo on the media host, and a placeholder, from the site's own media list. */
const REAL = content.media.images.find(
  (i) => !i.placeholder && !localPhoto(i.key) && i.widths.length > 1,
) as (typeof content.media.images)[number] & { version: string };
const PLACEHOLDER = content.media.images.find(
  (i) => i.placeholder,
) as (typeof content.media.images)[number];

const YT = "yt-aaaaaaaaaaa";

describe("esc", { tags: ["sanity"] }, () => {
  test("leaves no markup character unescaped, for any text (fast-check)", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        expect(esc(s)).not.toMatch(/[<>"']|&(?!amp;|lt;|gt;|quot;|#39;)/);
      }),
    );
  });

  test.each([
    [null, ""],
    [undefined, ""],
    [3, "3"],
    [`<a href="x">'&'</a>`, "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;"],
  ])("%j → %j", (value, want) => {
    expect(esc(value)).toBe(want);
  });
});

describe("held marks", { tags: ["sanity"] }, () => {
  test("heldText escapes first; heldHtml keeps the markup", () => {
    const mark = `${"⟦"}x${"⟧"}`;
    expect(heldText(`<b>${mark}`)).toBe(markHeld(`&lt;b&gt;${mark}`));
    expect(heldHtml(`<b>${mark}</b>`)).toBe(markHeld(`<b>${mark}</b>`));
  });
});

describe("t and plain", { tags: ["sanity"] }, () => {
  test("**name** becomes bold in HTML and plain elsewhere", () => {
    expect(t("A, **Mark Kurtz** & B")).toBe("A, <b>Mark Kurtz</b> &amp; B");
    expect(plain("A, **Mark Kurtz**")).toBe("A, Mark Kurtz");
    expect(plain(null)).toBe("");
  });
});

describe("slug", { tags: ["sanity"] }, () => {
  test("only lower-case letters, digits and inner dashes, and the same twice (fast-check)", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const out = slug(s);
        expect(out).toMatch(/^([a-z0-9]+(-[a-z0-9]+)*)?$/);
        expect(slug(out)).toBe(out);
      }),
    );
    expect(slug("**Red Hat** / AI & ML")).toBe("red-hat-ai-ml");
  });
});

describe("dates", { tags: ["sanity"] }, () => {
  test.each([
    ["2025-11-02", "Nov 2025", "November 2, 2025"],
    ["2024-01-01", "Jan 2024", "January 1, 2024"],
  ])("%s", (iso, short, long) => {
    expect([month(iso), longDate(iso)]).toEqual([short, long]);
  });
});

describe("dims", { tags: ["sanity"] }, () => {
  test("a YouTube thumbnail has YouTube's size, and a photo its own", () => {
    expect(dims(YT)).toEqual([YT_THUMB_SIZE.width, YT_THUMB_SIZE.height]);
    expect(dims(REAL.key)).toEqual([REAL.width, REAL.height]);
  });
});

describe("imgAttrs", { tags: ["sanity"] }, () => {
  const ctx = pageContext("studio/");
  test("a real photo with several sizes has a srcset; a placeholder or a thumbnail has none", () => {
    const file = (w: number): string => `${MEDIA_BASE}${REAL.key}/${w}-${REAL.version}.webp`;
    expect(imgAttrs(ctx, REAL.key)).toEqual({
      src: file(Math.max(...REAL.widths)),
      srcset: REAL.widths.map((w) => `${file(w)} ${w}w`).join(", "),
      width: REAL.width,
      height: REAL.height,
    });
    expect(imgAttrs(ctx, PLACEHOLDER.key).srcset).toBeUndefined();
    expect(imgAttrs(ctx, YT)).toMatchObject({ srcset: undefined, ...YT_THUMB_SIZE });
  });

  test("a photo kept in the repo that photos.yaml marks a placeholder is the placeholder everywhere", () => {
    const avatar = imageByKey("site/avatar") as { placeholder?: boolean };
    avatar.placeholder = true;
    onTestFinished(() => void delete avatar.placeholder);
    const a = imgAttrs(ctx, "site/avatar");
    expect(a.src).toBe(ctx.src("site/avatar"));
    expect(a.src).not.toMatch(/avatar/);
    expect(repoPhoto("site/avatar")).toBeUndefined();
  });

  test("a photo kept in the repo is its imported file at its own size", () => {
    const a = imgAttrs(ctx, "site/avatar");
    expect(a.src).toMatch(/avatar(\.[\w-]+)?\.webp/);
    expect(a.srcset).toBeUndefined();
    expect(a.width).toBeGreaterThan(0);
  });
});

describe("pageContext", { tags: ["smoke"] }, () => {
  test.each([
    ["", "", "./", "professional/"],
    ["professional/", "../", "../", "../professional/"],
    ["studio/antarctica/2/", "../../../", "../../../", "../../../professional/"],
    ["embed/studio/antarctica/film/", "../../../../", "../../../../", "../../../../professional/"],
    ["blog/feed.xml", "../", "../", "../professional/"],
  ])("links from %j are relative", (path, root, home, professional) => {
    const ctx = pageContext(path);
    expect(ctx.root).toBe(root);
    expect(ctx.href("")).toBe(home);
    expect(ctx.href("professional/")).toBe(professional);
  });

  test("keeps external links, fragments and queries working", () => {
    const ctx = pageContext("");
    expect(ctx.href("https://github.com/markurtz")).toBe("https://github.com/markurtz");
    expect(ctx.href("#report")).toBe("#report");
    expect(ctx.href("?kind=talk")).toBe("./?kind=talk");
  });

  test("never writes a root-relative link", () => {
    const ctx = pageContext("lab/projects/");
    for (const to of ["", "studio/", "blog/feed.xml", "favicon.svg"]) {
      expect(ctx.href(to).startsWith("/")).toBe(false);
      expect(ctx.asset(to).startsWith("/")).toBe(false);
    }
  });

  test("a placeholder photo shows its drawing, and a local photo its imported file", () => {
    const ctx = pageContext("studio/");
    expect(ctx.src("site/coming-soon")).toMatch(/album(\.[\w-]+)?\.svg/);
    expect(ctx.src("lab/projects/coffee-table/01")).toMatch(/build(\.[\w-]+)?\.svg/);
    expect(ctx.src("site/avatar")).toMatch(/avatar(\.[\w-]+)?\.webp/);
  });

  test("a real photo is its largest file, and a YouTube key its thumbnail", () => {
    const ctx = pageContext("");
    expect(ctx.src(REAL.key)).toBe(
      `${MEDIA_BASE}${REAL.key}/${Math.max(...REAL.widths)}-${REAL.version}.webp`,
    );
    expect(ctx.src(YT)).toMatch(/^https:\/\/i\.ytimg\.com\//);
  });

  test("a real film is its copies and poster on the media host; a placeholder has only the placeholder", () => {
    withMedia({
      films: [
        buildFilm({ key: "studio/x/film" }),
        buildFilm({ key: "studio/z/film", copies: [2160, 1080] }),
        buildFilm({ key: "studio/y/film", placeholder: true }),
      ],
    });
    const ctx = pageContext("");
    expect(ctx.film("studio/x/film")).toEqual({
      src: `${MEDIA_BASE}studio/x/film/video-1080p-0123abcd.mp4`,
      big: null,
      poster: `${MEDIA_BASE}studio/x/film/poster-0123abcd.jpg`,
    });
    expect(ctx.film("studio/z/film")).toMatchObject({
      src: `${MEDIA_BASE}studio/z/film/video-1080p-0123abcd.mp4`,
      big: `${MEDIA_BASE}studio/z/film/video-2160p-0123abcd.mp4`,
    });
    expect(ctx.film("studio/y/film")).toEqual({
      src: null,
      big: null,
      poster: expect.stringMatching(/film(\.[\w-]+)?\.svg/),
    });
  });

  test("a film's poster key stands for its poster, at the film's size", () => {
    withMedia({ films: [buildFilm({ key: "studio/x/film" })] });
    const ctx = pageContext("");
    const key = posterKey("studio/x/film");
    expect(ctx.src(key)).toBe(ctx.film("studio/x/film").poster);
    expect(dims(key)).toEqual([1920, 1080]);
    expect(imgAttrs(ctx, key)).toEqual({
      src: ctx.film("studio/x/film").poster,
      srcset: undefined,
      width: 1920,
      height: 1080,
    });
    expect(repoPhoto(key)).toBeUndefined();
    expect(posterFilm("studio/x/film")).toBeUndefined();
    expect(() => dims("studio/none-poster")).toThrow(/studio\/none-poster/);
  });

  test("throws on an image or film that no record or photos.yaml has", () => {
    const ctx = pageContext("");
    expect(() => ctx.src("no-such-photo")).toThrow(/no-such-photo/);
    expect(() => ctx.film("no-such-film")).toThrow(/no-such-film/);
  });
});
