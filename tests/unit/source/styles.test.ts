// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The stylesheets (style pass N-093): no refinements layer, and index.css imports only files that
// exist.
// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

describe("the stylesheets (style-pass N-093)", { tags: ["sanity"] }, () => {
  test("there is no refinements layer, and index.css imports only files that exist", () => {
    expect(existsSync("src/styles/site/19-refinements.css")).toBe(false);
    const imports = [
      ...readFileSync("src/styles/index.css", "utf8").matchAll(/@import "\.\/([^"]+)";/g),
    ].map((m) => m[1] as string);
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.filter((file) => !existsSync(`src/styles/${file}`))).toEqual([]);
  });
});
