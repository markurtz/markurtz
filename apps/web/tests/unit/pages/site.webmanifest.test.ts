// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The web app manifest: its colors come from the tokens, and every icon it names is in public/.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { GET, manifest } from "../../../src/pages/site.webmanifest";
import { dark, palette } from "@markurtz/tokens";
import { siteConfig } from "../../../src/site.config";

/** A file of the site's public folder, wherever the tests run from. */
const inPublic = (file: string): string =>
  fileURLToPath(new URL(`../../../public/${file}`, import.meta.url));

describe("manifest", { tags: ["sanity"] }, () => {
  test("takes its colors from the tokens and names icons that exist", () => {
    expect(manifest.name).toBe(siteConfig.name);
    expect(manifest.background_color).toBe(dark.bg);
    expect(manifest.theme_color).toBe(palette["navy-900"]);
    expect(manifest.icons.map((i) => i.src).filter((s) => !existsSync(inPublic(s)))).toEqual([]);
  });
});

describe("GET", { tags: ["smoke"] }, () => {
  test("serves the manifest as JSON", async () => {
    const res = await GET({} as Parameters<typeof GET>[0]);
    expect(res.headers.get("content-type")).toBe("application/manifest+json; charset=utf-8");
    expect(JSON.parse(await res.text())).toEqual(manifest);
  });
});
