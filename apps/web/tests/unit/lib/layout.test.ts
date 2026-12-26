// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The head's parts: the theme script's hash, the CSP, link previews and the
// Person data on Home.
import { createHash } from "node:crypto";
import { describe, expect, test, vi } from "vitest";
import { siteConfig } from "../../../src/site.config";
import { withEnv } from "@markurtz/testing/env";

type Layout = typeof import("../../../src/lib/layout");

/** The layout module under these build variables. */
const layoutWith = async (vars: Record<string, string | undefined>): Promise<Layout> => {
  withEnv({
    PUBLIC_MEDIA_BASE: undefined,
    PUBLIC_CF_ANALYTICS_TOKEN: undefined,
    WEB_PREVIEW: undefined,
    ...vars,
  });
  vi.resetModules();
  return import("../../../src/lib/layout");
};

describe("scriptHash", { tags: ["sanity"] }, () => {
  test("the CSP source is the script's base64 SHA-256", async () => {
    const l = await layoutWith({});
    const want = `'sha256-${createHash("sha256").update(l.THEME_SCRIPT).digest("base64")}'`;
    expect(l.scriptHash(l.THEME_SCRIPT)).toBe(want);
  });
});

describe("csp", { tags: ["sanity"] }, () => {
  test("no inline code but the theme script, and the media host's origin for photos and films", async () => {
    const l = await layoutWith({ PUBLIC_MEDIA_BASE: "https://m.example.test/media/" });
    const policy = l.csp();
    expect(policy).not.toContain("unsafe-inline");
    expect(policy).toContain(
      `script-src 'self' 'wasm-unsafe-eval' ${l.scriptHash(l.THEME_SCRIPT)};`,
    );
    expect(policy).toContain("img-src 'self' data: https://i.ytimg.com https://m.example.test;");
    expect(policy).toContain("media-src 'self' https://m.example.test;");
    expect(policy).toContain("connect-src 'self';");
  });

  test("a relative media address adds no origin", async () => {
    const l = await layoutWith({ PUBLIC_MEDIA_BASE: "media/" });
    expect(l.csp()).toContain("media-src 'self';");
  });

  test("the production beacon adds Cloudflare's script and report origins", async () => {
    const l = await layoutWith({
      PUBLIC_CF_ANALYTICS_TOKEN: "ffffffffffffffffffffffffffffffff",
      PROD: "1",
    });
    expect(l.csp()).toContain("https://static.cloudflareinsights.com;");
    expect(l.csp()).toContain("connect-src 'self' https://cloudflareinsights.com;");
  });
});

describe("csp by kind", { tags: ["sanity"] }, () => {
  test("a public page may run the search's WebAssembly; a private one may not", async () => {
    const l = await layoutWith({});
    expect(l.csp("public")).toBe(l.csp());
    expect(l.csp("public")).toMatch(/script-src [^;]*'wasm-unsafe-eval'/);
    expect(l.csp("private")).not.toContain("wasm-unsafe-eval");
  });

  test("a private page differs in what it has no use for: WebAssembly and YouTube", async () => {
    const l = await layoutWith({});
    expect(
      l
        .csp("public")
        .replace(" 'wasm-unsafe-eval'", "")
        .replace(" https://i.ytimg.com", "")
        .replace("frame-src https://www.youtube-nocookie.com", "frame-src 'none'"),
    ).toBe(l.csp("private"));
    expect(l.csp("private")).not.toMatch(/youtube|ytimg/);
    expect(l.csp("quiet")).toBe(l.csp("public"));
    expect(l.csp("public").match(/wasm-unsafe-eval/g)).toHaveLength(1);
    expect(l.csp("public")).not.toMatch(/'unsafe-eval'|'unsafe-inline'/);
  });

  test("no policy has a doubled or a trailing space, with the media host on the site or off it", async () => {
    for (const base of ["/media/", "https://m.example.test/"]) {
      // oxlint-disable-next-line no-await-in-loop -- each host is its own fresh module
      const l = await layoutWith({ PUBLIC_MEDIA_BASE: base });
      for (const policy of [l.csp("public"), l.csp("private"), l.embedCsp()]) {
        expect(policy).not.toMatch(/ {2}| ;| $/);
        // The host as a source of its own, not as part of another.
        const sources = policy.split(/[ ;]+/);
        expect(sources.some((source) => source === "https://m.example.test")).toBe(
          base.startsWith("https"),
        );
      }
    }
  });

  test("only a public page lets the production beacon load and report", async () => {
    const l = await layoutWith({
      PUBLIC_CF_ANALYTICS_TOKEN: "ffffffffffffffffffffffffffffffff",
      PROD: "1",
    });
    expect(l.counted("public")).toBe(true);
    expect(l.counted("private")).toBe(false);
    expect(l.csp("public")).toContain("cloudflareinsights.com");
    expect(l.csp("private")).not.toContain("cloudflareinsights.com");
    // The page a dead link opens keeps the search but loads no beacon.
    expect(l.counted("quiet")).toBe(false);
    expect(l.csp("quiet")).not.toContain("cloudflareinsights.com");
    expect(l.csp("quiet")).toContain("'wasm-unsafe-eval'");
  });
});

describe("cspKindOf", { tags: ["sanity"] }, () => {
  test.each([
    ["", "public"],
    ["studio/", "public"],
    ["studio/iceland-2025/", "public"],
    ["blog/some-post/", "public"],
    ["404.html", "public"],
    ["studio/clients/", "private"],
    ["studio/clients/gallery/", "private"],
    ["s/", "private"],
    ["s/token/", "private"],
    ["link-expired/", "quiet"],
  ] as const)("%o is %s", async (path, kind) => {
    const l = await layoutWith({});
    expect(l.cspKindOf(path)).toBe(kind);
  });

  test("every private folder is a whole folder, and the portal is among them", async () => {
    const l = await layoutWith({});
    for (const path of [...l.PRIVATE_PATHS, ...l.QUIET_PATHS])
      expect(path).toMatch(/^[a-z][a-z/-]*\/$/);
  });
});

describe("previewFilmSize", { tags: ["sanity"] }, () => {
  test.each([
    [
      { width: 3840, height: 2160 },
      { width: 1920, height: 1080 },
    ],
    [
      { width: 1920, height: 1080 },
      { width: 1920, height: 1080 },
    ],
    [
      { width: 1080, height: 1920 },
      { width: 1080, height: 1920 },
    ],
    [
      { width: 4096, height: 1716 },
      { width: 2578, height: 1080 },
    ],
  ])("%o plays as %o, its short side 1080", async (film, size) => {
    const l = await layoutWith({});
    expect(l.previewFilmSize(film)).toEqual(size);
  });

  test.each([[undefined], [{ width: 0, height: 0 }], [{ width: 1920, height: Number.NaN }]])(
    "a film whose size isn't known (%o) states none",
    async (film) => {
      const l = await layoutWith({});
      expect(l.previewFilmSize(film)).toBeNull();
    },
  );
});

describe("ogImageKey", { tags: ["sanity"] }, () => {
  test.each([
    ["a film's poster first", { film: { key: "f" }, image: "studio/a/01" }, "f-poster"],
    ["then the photo", { image: "studio/a/01" }, "studio/a/01"],
    ["not a YouTube thumbnail", { image: "yt-aaaaaaaaaaa" }, ""],
    ["else the banner", {}, ""],
  ])("%s", async (_name, page, key) => {
    const l = await layoutWith({});
    expect(l.ogImageKey(page as Parameters<Layout["ogImageKey"]>[0])).toBe(key);
  });
});

describe("personLd", { tags: ["sanity"] }, () => {
  test("names Mark, the job and every profile", async () => {
    const l = await layoutWith({});
    expect(l.personLd()).toMatchObject({
      "@type": "Person",
      name: siteConfig.name,
      worksFor: { name: siteConfig.job.org },
      sameAs: siteConfig.profiles.map((p) => p.url),
    });
  });
});

describe("banner", { tags: ["sanity"] }, () => {
  test.each([
    ["professional/research/", "professional"],
    ["lab/projects/", "lab"],
    ["studio/a/1/", "studio"],
    ["blog/x/", "blog"],
    ["", "default"],
    ["about/", "default"],
  ])("%s → %s", async (path, want) => {
    expect((await layoutWith({})).banner(path)).toBe(want);
  });
});
