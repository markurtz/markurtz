// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The head's parts: the theme script's hash, the CSP (site-source N-090), link previews and the
// Person data on Home.
import { createHash } from "node:crypto";
import { describe, expect, test, vi } from "vitest";
import { siteConfig } from "../../../src/site.config";
import { withEnv } from "../../helpers/env";

type Layout = typeof import("../../../src/lib/layout");

/** The layout module under these build variables. */
const layoutWith = async (vars: Record<string, string | undefined>): Promise<Layout> => {
  withEnv({
    PUBLIC_MEDIA_BASE: undefined,
    PUBLIC_CF_ANALYTICS_TOKEN: undefined,
    WEB_BASE_PATH: undefined,
    ...vars,
  });
  vi.resetModules();
  return import("../../../src/lib/layout");
};

describe("scriptHash and styleHash", { tags: ["sanity"] }, () => {
  test("the CSP source is the script's base64 SHA-256", async () => {
    const l = await layoutWith({});
    const want = `'sha256-${createHash("sha256").update(l.THEME_SCRIPT).digest("base64")}'`;
    expect(l.scriptHash(l.THEME_SCRIPT)).toBe(want);
    expect(l.styleHash(l.THEME_SCRIPT)).toBe(want);
  });
});

describe("csp", { tags: ["sanity"] }, () => {
  test("no inline code but the theme script, and the media host's origin for photos and films", async () => {
    const l = await layoutWith({ PUBLIC_MEDIA_BASE: "https://m.example.test/media/" });
    const policy = l.csp();
    expect(policy).not.toContain("unsafe-inline");
    expect(policy).toContain(`script-src 'self' ${l.scriptHash(l.THEME_SCRIPT)};`);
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

describe("mediaUrl", { tags: ["sanity"] }, () => {
  test("joins the media address and the file", async () => {
    const l = await layoutWith({ PUBLIC_MEDIA_BASE: "https://m.example.test" });
    expect(l.mediaUrl("a/video-1.mp4")).toBe("https://m.example.test/a/video-1.mp4");
  });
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
    ["workshop/", "workshop"],
    ["studio/a/1/", "studio"],
    ["blog/x/", "blog"],
    ["", "default"],
    ["about/", "default"],
  ])("%s → %s", async (path, want) => {
    expect((await layoutWith({})).banner(path)).toBe(want);
  });
});
