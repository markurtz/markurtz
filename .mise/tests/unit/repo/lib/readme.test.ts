// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The README's generated blocks and the content guide: each
// block is rewritten from content, text outside the markers is kept, and `--check` fails when the
// README or src/content/README.md is stale.
import { cpSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, onTestFinished, test } from "vitest";
import { parse, stringify } from "yaml";
import { GUIDE } from "../../../../tasks/repo/lib/content-guide";
import { main } from "../../../../tasks/repo/lib/readme";
import { ui } from "../../../../../apps/web/src/i18n/ui";
import { captureConsole } from "@markurtz/testing/console";
import { readIn, repoFile, tempDir, writeIn } from "@markurtz/testing/fs";

const README = "README.md";
const CONTENT = "apps/web/src/content";
const SOFTWARE = `${CONTENT}/professional/software`;

/** A copy of what the command reads: the content, the two generated files and the kinds. */
const copy = (): string => {
  const dir = tempDir({
    "packages/content/src/kinds.ts": repoFile("packages/content/src/kinds.ts"),
    [README]: repoFile(README),
  });
  cpSync(CONTENT, join(dir, CONTENT), { recursive: true });
  return dir;
};

/** A block's text in a README. */
const blockOf = (text: string, name: string): string | undefined =>
  new RegExp(`<!-- >>> site:${name} -->\\n?([\\s\\S]*?)\\n?<!-- <<< site:${name} -->`).exec(
    text,
  )?.[1];

/** The README's featured block once only this software is pinned, in this order. */
const featured = (pinned: readonly string[]): string | undefined => {
  captureConsole();
  const dir = copy();
  for (const { name } of readdirSync(join(dir, SOFTWARE), { withFileTypes: true }).filter((e) =>
    e.isDirectory(),
  )) {
    const file = `${SOFTWARE}/${name}/page.yaml`;
    const page = parse(readIn(dir, file)) as Record<string, unknown>;
    const at = pinned.indexOf(name);
    // Equal in every way but the date, the newest comes first.
    const pin = at < 0 ? { pin: undefined, priority: undefined } : { pin: true, priority: 1 };
    writeIn(dir, file, stringify({ ...page, ...pin, date: `${2020 - at}-01-01` }));
  }
  expect(main(false, dir)).toBe(0);
  return blockOf(readIn(dir, README), "featured");
};

/** The site's description while the rest of a test runs. */
const describedAs = (text: string): void => {
  const words = ui.en as Record<string, string>;
  const before = words["site.description"] ?? "";
  words["site.description"] = text;
  onTestFinished(() => void (words["site.description"] = before));
};

describe("the introduction", { tags: ["sanity"] }, () => {
  test("is the site's description", () => {
    expect(blockOf(repoFile(README), "intro")).toBe(ui.en["site.description"]);
  });

  test.each([
    ["a ⟦guess⟧ here", "a guess here"],
    ["missing [confirm year]", "missing"],
    ["**bold** a | b", "bold a \\| b"],
  ])("%j becomes %j", (text, want) => {
    captureConsole();
    describedAs(text);
    const dir = copy();
    expect(main(false, dir)).toBe(0);
    expect(blockOf(readIn(dir, README), "intro")).toBe(want);
  });
});

describe("the pinned software", { tags: ["sanity"] }, () => {
  const LINKS = {
    guidellm: "[guidellm](https://github.com/vllm-project/guidellm)",
    speculators: "[speculators](https://github.com/vllm-project/speculators)",
    "llm-compressor": "[llm-compressor](https://github.com/vllm-project/llm-compressor)",
  };

  test.each([
    [["guidellm"], LINKS.guidellm],
    [["speculators", "guidellm"], `${LINKS.speculators} and ${LINKS.guidellm}`],
    [
      ["guidellm", "llm-compressor", "speculators"],
      `${LINKS.guidellm}, ${LINKS["llm-compressor"]} and ${LINKS.speculators}`,
    ],
  ])("%j is named in its order, each linked to GitHub, and nothing else is", (pinned, want) => {
    expect(featured(pinned)).toBe(want);
  });

  test("stops when nothing is pinned, since the sentence names it", () => {
    expect(() => featured([])).toThrow("README.md names the pinned software, and none is pinned");
  });
});

describe("main", { tags: ["regression"] }, () => {
  test("the README and src/content/README.md are current", () => {
    captureConsole();
    expect(main(true)).toBe(0);
  });

  test("--check names each stale file; a write fixes them", () => {
    const printed = captureConsole();
    const dir = copy();
    writeIn(dir, README, repoFile(README).replace(/(site:featured -->)[^<]*/, "$1stale"));
    // A table edited by hand; the words around it are the guide's own and are kept.
    const edited = repoFile(GUIDE)
      .replace("| Key | What it is |", "| Key | Its meaning |")
      .replace("# Content", "# The content");
    writeIn(dir, GUIDE, edited);
    expect(main(true, dir)).toBe(1);
    expect(printed.error).toEqual([
      `${README} is out of date with apps/web/src/content/: run \`mise run format\`.`,
      `${GUIDE} is out of date with apps/web/src/content/: run \`mise run format\`.`,
    ]);
    expect(main(false, dir)).toBe(0);
    expect(readIn(dir, README)).toBe(repoFile(README));
    expect(readIn(dir, GUIDE)).toBe(repoFile(GUIDE).replace("# Content", "# The content"));
    expect(main(false, dir)).toBe(0);
    // A second write finds both current and touches neither.
    expect(printed.log).toEqual([`Wrote ${README}`, `Wrote ${GUIDE}`]);
  });
});
