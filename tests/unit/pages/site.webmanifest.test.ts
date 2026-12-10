// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The web app manifest: its colors come from the tokens, and every icon it names is in public/.
import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { GET, manifest } from "../../../src/pages/site.webmanifest";
import { dark, palette } from "../../../src/lib/tokens";

describe("manifest", { tags: ["sanity"] }, () => {
  test("takes its colors from the tokens and names icons that exist", () => {
    expect(manifest.background_color).toBe(dark.bg);
    expect(manifest.theme_color).toBe(palette["navy-900"]);
    expect(manifest.icons.map((i) => i.src).filter((s) => !existsSync(`public/${s}`))).toEqual([]);
  });
});

describe("GET", { tags: ["smoke"] }, () => {
  test("serves the manifest as JSON", async () => {
    const res = await GET({} as Parameters<typeof GET>[0]);
    expect(res.headers.get("content-type")).toBe("application/manifest+json");
    expect(JSON.parse(await res.text())).toEqual(manifest);
  });
});
