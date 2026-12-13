// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The logo copier: each logo saved from the address its record names, in its own form, a mark cut
// from a logo with its name beside it, records without a source left alone, and a failed fetch
// named.
// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, test, vi } from "vitest";
import { kindOf, LOGOS, main, markOf } from "../../../.mise/lib/logos";
import { captureConsole } from "@markurtz/testing/console";
import { tempDir } from "@markurtz/testing/fs";

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>';

/** A 60×20 logo: a 20×20 mark on the left, then a gap, then a 20×20 "name". */
const wide = async (): Promise<Buffer> =>
  sharp({
    create: { width: 60, height: 20, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([
      {
        input: { create: { width: 20, height: 20, channels: 4, background: "#000" } },
        left: 0,
        top: 0,
      },
      {
        input: { create: { width: 20, height: 10, channels: 4, background: "#000" } },
        left: 40,
        top: 5,
      },
    ])
    .png()
    .toBuffer();

const answer = (body: string | Buffer, type: string, status = 200): Response =>
  new Response(typeof body === "string" ? body : new Uint8Array(body), {
    status,
    headers: { "content-type": type },
  });

describe("the logo copier", { tags: ["sanity"] }, () => {
  test("names an SVG or PNG by its type or its address, and refuses anything else", () => {
    expect(kindOf("https://x/a.svg")).toBe("svg");
    expect(kindOf("https://x/a", "image/png")).toBe("png");
    expect(() => kindOf("https://x/a.jpg", "image/jpeg")).toThrow(/not an SVG or PNG/);
  });

  test("a mark is the left part, trimmed and centered on a square", async () => {
    const mark = await markOf(await wide(), 30);
    expect(await sharp(mark).metadata()).toMatchObject({ width: 20, height: 20 });
  });

  test("saves each version in its own form, replaces the old one, and leaves sourceless records alone", async () => {
    const printed = captureConsole();
    const site = tempDir({
      "src/content/software/a.yaml":
        "logo: a\nlogoFrom:\n  light: https://x/a-black.svg\n  dark: https://x/a-white.png\n",
      "src/content/software/b.yaml": "logo: b\nlogoFrom:\n  light: https://x/b.png\n  keep: 30\n",
      "src/content/software/c.yaml": "logo: c\n",
      "src/content/software/d.yaml": "logo: none\n",
      [`${LOGOS}/a-light.png`]: "old",
      [`${LOGOS}/c-light.svg`]: SVG,
    });
    const png = await wide();
    const got: string[] = [];
    const code = await main(site, async (a) => {
      got.push(a);
      return a.endsWith(".svg") ? answer(SVG, "image/svg+xml") : answer(png, "image/png");
    });
    expect(code).toBe(0);
    expect(got).toEqual(["https://x/a-black.svg", "https://x/a-white.png", "https://x/b.png"]);
    expect(readdirSync(join(site, LOGOS)).toSorted()).toEqual([
      "a-dark.png",
      "a-light.svg",
      "b-light.png",
      "c-light.svg",
    ]);
    expect(readFileSync(join(site, LOGOS, "a-light.svg"), "utf8")).toBe(SVG);
    expect(await sharp(join(site, LOGOS, "b-light.png")).metadata()).toMatchObject({ width: 20 });
    expect(printed.log).toContain("a-light.svg from https://x/a-black.svg");
  });

  test("a failed fetch is named and fails the run, and keeps the file it had", async () => {
    const printed = captureConsole();
    const site = tempDir({
      "src/content/software/a.yaml": "logo: a\nlogoFrom:\n  light: https://x/a.svg\n",
      [`${LOGOS}/a-light.svg`]: SVG,
    });
    expect(await main(site, async () => answer("", "text/plain", 404))).toBe(1);
    expect(printed.error).toEqual(["a-light: https://x/a.svg answered 404"]);
    expect(existsSync(join(site, LOGOS, "a-light.svg"))).toBe(true);
  });

  test("fetches from the network by default, following redirects", async () => {
    captureConsole();
    const site = tempDir({
      "src/content/software/a.yaml": "logo: a\nlogoFrom:\n  light: https://x/a.svg\n",
      [`${LOGOS}/a-light.svg`]: SVG,
    });
    const fetch = vi.fn<typeof globalThis.fetch>(async () => answer(SVG, "image/svg+xml"));
    vi.stubGlobal("fetch", fetch);
    try {
      expect(await main(site)).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(fetch).toHaveBeenCalledWith("https://x/a.svg", { redirect: "follow" });
  });
});
