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
import { blocks, fill, main, md, POSTS, README, readOr } from "../../../../tasks/repo/lib/readme";
import {
  buildContent,
  buildPost,
  buildRepo,
  buildTalk,
} from "../../../../../apps/web/tests/helpers/builders";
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

describe("blocks", { tags: ["sanity"] }, () => {
  const content = buildContent({
    software: [buildRepo({ pin: true, name: "kept", desc: "a | b" }), buildRepo({ name: "not" })],
    posts: Array.from({ length: POSTS + 1 }, (_, i) =>
      buildPost({ title: `p${i}`, date: `2024-01-0${i + 1}` }),
    ),
    talks: [
      buildTalk({ title: "filmed", priority: 3 }),
      buildTalk({ title: "event only", priority: 3, yt: undefined, event: "https://e.example/" }),
      buildTalk({
        title: "slides only",
        priority: 3,
        yt: undefined,
        event: undefined,
        slides: "papers/deck.pdf",
      }),
      buildTalk({ title: "minor" }),
    ],
  });
  const b = blocks(content);

  test("lists only pinned software, escaping its cells", () => {
    expect(b["software"]).toContain(
      "| [kept](https://github.com/someone/kept) | a \\| b | Creator |",
    );
    expect(b["software"]).not.toContain("[not]");
  });

  test(`lists the newest ${POSTS} posts, newest first, with their source`, () => {
    const lines = b["posts"]?.split("\n") ?? [];
    expect(lines).toHaveLength(POSTS);
    expect(lines[0]).toBe("- 2024-01-06: [p5](https://example.com/post) (A blog)");
  });

  test("links a hosted post to its page, and an archived one to the site", () => {
    const site = content.site.url;
    const { posts } = blocks(
      buildContent({
        posts: [
          buildPost({ hosted: true, slug: "here", source: undefined, url: undefined }),
          buildPost({ archived: true, url: undefined, date: "2023-01-01" }),
        ],
      }),
    );
    expect(posts).toBe(
      `- 2024-01-02: [A post](${new URL("blog/here/", site).href})\n- 2023-01-01: [A post](${site}) (A blog)`,
    );
  });

  test("lists the highest-priority talks, linking the video, else the event page, else the slides", () => {
    expect(b["talks"]).toBe(
      "- [filmed](https://www.youtube.com/watch?v=abcdefghijk), A venue, 2024\n" +
        "- [event only](https://e.example/), A venue, 2024\n" +
        `- [slides only](${new URL("papers/deck.pdf", content.site.url).href}), A venue, 2024`,
    );
  });

  test("names the site's address and each profile", () => {
    expect(b["profiles"]?.split(" · ")).toHaveLength(content.site.profiles.length + 1);
    expect(b["intro"]).toMatch(/\*\*\[[^\]]+\]\(https:/);
  });
});

describe("fill", { tags: ["sanity"] }, () => {
  test("replaces each block's body and keeps everything around it", () => {
    const readme = "top\n<!-- >>> site:a -->\nold\n<!-- <<< site:a -->\nbottom\n";
    expect(fill(readme, { a: "new" })).toBe(
      "top\n<!-- >>> site:a -->\nnew\n<!-- <<< site:a -->\nbottom\n",
    );
  });

  test("a block with no markers stops, naming it", () => {
    expect(() => fill("nothing", { talks: "x" })).toThrow("README.md has no site:talks block");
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
    });
    cpSync("apps/web/src/content", join(dir, "apps/web/src/content"), { recursive: true });
    writeIn(dir, README, repoFile(README).replace(/(site:talks -->\n)[^<]*/, "$1stale\n"));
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
