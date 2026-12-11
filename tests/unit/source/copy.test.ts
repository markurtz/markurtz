// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// N-091: no visible copy in components, layouts or pages. Words live in content/ (records and page
// files) and src/i18n/ui.ts; markup only places them.
// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { withoutElements } from "../../helpers/markup";

const FILES = Object.keys(
  import.meta.glob([
    "../../../src/components/*.astro",
    "../../../src/layouts/*.astro",
    "../../../src/pages/**/*.astro",
  ]),
);

/** Punctuation that may sit in markup between placed words. */
const PUNCTUATION = /^[\s·/↗+:;,.()-]*$/;

/** The words an Astro file's markup writes itself: outside its frontmatter, scripts and expressions. */
const literalText = (source: string): string[] => {
  const markup = withoutElements(source.replace(/^---\n[\s\S]*?\n---\n/, ""), ["style", "script"]);
  let depth = 0;
  let outside = "";
  for (const ch of markup) {
    if (ch === "{") depth++;
    else if (ch === "}") depth--;
    else if (depth === 0) outside += ch;
  }
  return outside
    .replace(/<[^>]*>/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => !PUNCTUATION.test(line));
};

/** Attributes people read or hear, written as literal words. */
const READ_ATTRS = /\b(?:aria-label|title|placeholder|alt)="[^"]*[A-Za-z][^"]*"/g;

describe("copy lives in content and the interface strings", { tags: ["sanity"] }, () => {
  test.each(FILES)("%s writes no words of its own", (file) => {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    expect(literalText(source)).toEqual([]);
    expect(source.match(READ_ATTRS) ?? []).toEqual([]);
  });
});
