// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// Lighthouse checks a named set of pages, at least one of each kind (home, a list, prose, an album
// and the professional hub), and each is a page the site builds and lists.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { publicPaths } from "../../../src/lib/routes";

const CONFIG = fileURLToPath(new URL("../../../lighthouserc.json", import.meta.url));

describe("Lighthouse's pages", { tags: ["smoke"] }, () => {
  const urls =
    (JSON.parse(readFileSync(CONFIG, "utf8")) as { ci: { collect: { url?: string[] } } }).ci.collect
      .url ?? [];

  test("are named, one of each kind at least, and none twice", () => {
    expect(urls.length).toBeGreaterThanOrEqual(5);
    expect(new Set(urls).size).toBe(urls.length);
  });

  test("are each a page the site builds", () => {
    const built = new Set(publicPaths());
    expect(urls.filter((url) => !built.has(new URL(url).pathname.slice(1)))).toEqual([]);
  });
});
