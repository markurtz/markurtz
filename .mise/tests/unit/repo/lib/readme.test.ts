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
import { and, blocks, main, md, README } from "../../../../tasks/repo/lib/readme";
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

describe("main", { tags: ["regression"] }, () => {
  test("the README and src/content/README.md are current", () => {
    captureConsole();
    expect(main(true)).toBe(0);
  });

  test("--check names each stale file; a write fixes them", () => {
    const printed = captureConsole();
    const dir = tempDir({
      "packages/content/src/kinds.ts": repoFile("packages/content/src/kinds.ts"),
    });
    cpSync("apps/web/src/content", join(dir, "apps/web/src/content"), { recursive: true });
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
