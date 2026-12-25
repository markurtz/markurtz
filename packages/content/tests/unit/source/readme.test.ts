// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The package's README lists every module it gives other packages, so none goes undocumented.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const read = (name: string) => readFileSync(new URL(`../../../${name}`, import.meta.url), "utf8");

describe("the README", { tags: ["sanity"] }, () => {
  test("lists every module the package exports in its files table", () => {
    const exported = Object.values(
      (JSON.parse(read("package.json")) as { exports: Record<string, string> }).exports,
    ).map((file) => file.replace(/^\.\//, ""));
    const rows = read("README.md").matchAll(/^\| `(src\/[\w-]+\.ts)` +\|/gm);
    const listed = new Set([...rows].map((m) => m[1]));
    expect(exported.filter((file) => !listed.has(file))).toEqual([]);
  });
});
