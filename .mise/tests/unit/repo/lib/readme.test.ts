// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The README's generated blocks and the content guide: each
// block is rewritten from content, text outside the markers is kept, and `--check` fails when the
// README or src/content/README.md is stale.
import { cpSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { GUIDE } from "../../../../tasks/repo/lib/content-guide";
import { and, blocks, fill, main, md, README, readOr } from "../../../../tasks/repo/lib/readme";
import { buildContent, buildRepo } from "../../../../../apps/web/tests/helpers/builders";
import { captureConsole } from "@markurtz/testing/console";
import { readIn, repoFile, tempDir, writeIn } from "@markurtz/testing/fs";

describe("md", { tags: ["sanity"] }, () => {
  test.each([
    ["a ⟦guess⟧ here", "a guess here"],
    ["missing [confirm year]", "missing"],
    ["**bold** a | b", "bold a \\| b"],
  ])("%j becomes %j", (text, want) => {
    expect(md(text)).toBe(want);
  });
});

describe("readOr", { tags: ["sanity"] }, () => {
  test("is the file's text, or nothing when it doesn't exist", () => {
    const dir = tempDir({ "a.md": "hi" });
    expect(readOr(join(dir, "a.md"))).toBe("hi");
    expect(readOr(join(dir, "none.md"))).toBe("");
  });
});

describe("and", { tags: ["sanity"] }, () => {
  test.each([
    [[], ""],
    [["a"], "a"],
    [["a", "b"], "a and b"],
    [["a", "b", "c"], "a, b and c"],
  ])("%j reads %j", (names, want) => {
    expect(and(names)).toBe(want);
  });
});

describe("blocks", { tags: ["sanity"] }, () => {
  test("the intro is the site's description", () => {
    const content = buildContent({ software: [buildRepo({ pin: true })] });
    expect(blocks(content)["intro"]).toBe(md(content.site.description));
  });

  test("names only the pinned software, in its order, each linked to GitHub", () => {
    const content = buildContent({
      software: [
        buildRepo({ pin: true, title: "first", repo: "someone/first" }),
        buildRepo({ title: "not", repo: "someone/not" }),
        buildRepo({ pin: true, title: "second", repo: "org/second" }),
      ],
    });
    expect(blocks(content)["featured"]).toBe(
      "[first](https://github.com/someone/first) and [second](https://github.com/org/second)",
    );
  });

  test("stops when nothing is pinned, since the sentence names it", () => {
    expect(() =>
      blocks(buildContent({ software: [buildRepo({ title: "not", repo: "someone/not" })] })),
    ).toThrow("README.md names the pinned software, and none is pinned");
  });
});

describe("fill", { tags: ["sanity"] }, () => {
  test("replaces a block on lines of its own and keeps everything around it", () => {
    const readme = "top\n<!-- >>> site:a -->\nold\n<!-- <<< site:a -->\nbottom\n";
    expect(fill(readme, { a: "new" })).toBe(
      "top\n<!-- >>> site:a -->\nnew\n<!-- <<< site:a -->\nbottom\n",
    );
  });

  test("an empty block on lines of its own gets its body on a line of its own", () => {
    expect(fill("<!-- >>> site:a -->\n<!-- <<< site:a -->", { a: "new" })).toBe(
      "<!-- >>> site:a -->\nnew\n<!-- <<< site:a -->",
    );
  });

  test("replaces a block inside a sentence and keeps it inline", () => {
    const readme = "I made <!-- >>> site:a -->old<!-- <<< site:a -->, then more.";
    expect(fill(readme, { a: "x and y" })).toBe(
      "I made <!-- >>> site:a -->x and y<!-- <<< site:a -->, then more.",
    );
  });

  test("a block with no markers stops, naming it", () => {
    expect(() => fill("nothing", { featured: "x" })).toThrow(
      "README.md has no site:featured block",
    );
  });
});

describe("main", { tags: ["regression"] }, () => {
  test("the README and src/content/README.md are current", () => {
    captureConsole();
    expect(main(true)).toBe(0);
  });

  test("--check names each stale file; a write fixes them", () => {
    const printed = captureConsole();
    const dir = tempDir({
      "apps/web/src/lib/content/schema.ts": repoFile("apps/web/src/lib/content/schema.ts"),
      "packages/content/src/kinds.ts": repoFile("packages/content/src/kinds.ts"),
    });
    cpSync("apps/web/src/content", join(dir, "apps/web/src/content"), { recursive: true });
    writeIn(dir, README, repoFile(README).replace(/(site:featured -->)[^<]*/, "$1stale"));
    writeIn(dir, GUIDE, "stale");
    expect(main(true, dir)).toBe(1);
    expect(printed.error).toEqual([
      `${README} is out of date with apps/web/src/content/: run \`mise run format\`.`,
      `${GUIDE} is out of date with apps/web/src/content/: run \`mise run format\`.`,
    ]);
    expect(main(false, dir)).toBe(0);
    expect(readIn(dir, README)).toBe(repoFile(README));
    expect(readIn(dir, GUIDE)).toBe(repoFile(GUIDE));
    expect(main(false, dir)).toBe(0);
    expect(printed.log.slice(-2)).toEqual([`${README} is current`, `${GUIDE} is current`]);
  });
});
