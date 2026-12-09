// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { blocks, fill } from "../../.config/mise/scripts/readme";
import { readContent } from "../../.config/mise/scripts/content";

describe("README blocks (N-146) @sanity", () => {
  const bodies = blocks(readContent());

  test("lists the pinned software, newest posts and featured talks without held marks", () => {
    expect(bodies["software"]).toContain(
      "[llm-compressor](https://github.com/vllm-project/llm-compressor)",
    );
    expect(bodies["posts"]?.split("\n")).toHaveLength(5);
    expect(bodies["talks"]).toMatch(/youtube\.com\/watch\?v=/);
    expect(bodies["intro"]).toContain("(https://markurtz.com/)");
    expect(bodies["profiles"]).toContain("[GitHub](https://github.com/markurtz)");
    for (const body of Object.values(bodies)) expect(body).not.toMatch(/⟦|\[confirm/);
  });

  test("rewrites only the text between the markers", () => {
    const before = "top\n<!-- >>> site:posts -->\nold\n<!-- <<< site:posts -->\nbottom\n";
    expect(fill(before, { posts: "new" })).toBe(
      "top\n<!-- >>> site:posts -->\nnew\n<!-- <<< site:posts -->\nbottom\n",
    );
  });

  test("fails when a block's markers are missing", () => {
    expect(() => fill("no markers", { posts: "x" })).toThrow(/site:posts/);
  });

  test("the committed README is current", () => {
    const readme = readFileSync("README.md", "utf8");
    expect(fill(readme, bodies)).toBe(readme);
  });
});
