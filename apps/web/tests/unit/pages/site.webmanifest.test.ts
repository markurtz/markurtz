// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The web app manifest: its colors come from the tokens, and every icon it names is in public/.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { GET } from "../../../src/pages/site.webmanifest";
import { dark, palette } from "@markurtz/tokens";
import { siteConfig } from "../../../src/site.config";

/** A file of the site's public folder, wherever the tests run from. */
const inPublic = (file: string): string =>
  fileURLToPath(new URL(`../../../public/${file}`, import.meta.url));

describe("manifest", { tags: ["sanity"] }, () => {
  test("takes its colors from the tokens and names icons that exist", async () => {
    const manifest = (await (GET as () => Response)().json()) as {
      name: string;
      background_color: string;
      theme_color: string;
      icons: { src: string }[];
    };
    expect(manifest.icons.length).toBeGreaterThan(0);
    expect(manifest.name).toBe(siteConfig.name);
    expect(manifest.background_color).toBe(dark.bg);
    expect(manifest.theme_color).toBe(palette["navy-900"]);
    expect(manifest.icons.map((i) => i.src).filter((s) => !existsSync(inPublic(s)))).toEqual([]);
  });
});
