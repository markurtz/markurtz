// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The site's files as every screen reads them: pages, media records and the settings.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  pageAt,
  pagesOf,
  picturesIn,
  recordIn,
  siteFileIn,
  siteIn,
  titlesIn,
} from "../../../src/site/files.ts";
import { scratch } from "../../helpers/media.ts";

/** Writes files into a content folder, by path. */
const write = (dir: string, files: Record<string, string>): string => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
};

const TOOL = "professional/software/tool";

describe("the site's files as read", { tags: ["smoke"] }, () => {
  test("a page gives its title, kind, draft mark and facts, and Home and an untitled page a name", () => {
    const dir = write(scratch(), {
      "page.yaml": "body: []\n",
      [`${TOOL}/page.yaml`]: "title: Tool\ndraft: true\nfacts:\n  owner: me\n",
      "blog/page.yaml": "- not a map\n",
      "_example/page.yaml": "title: Template\n",
    });
    expect(pageAt(dir, TOOL)).toMatchObject({
      title: "Tool",
      draft: true,
      facts: { owner: "me" },
      kind: { name: "software" },
    });
    expect(pageAt(dir, "nowhere")).toBeUndefined();
    expect(pagesOf(dir)).toHaveLength(3);
    expect(Object.fromEntries(titlesIn(dir))).toEqual({
      "/": "Home",
      "/blog/": "blog",
      [`/${TOOL}/`]: "Tool",
    });
  });

  test("a file changed between two reads is read again, and one that went is gone", () => {
    const dir = write(scratch(), { [`${TOOL}/page.yaml`]: "title: Was\n" });
    const was = pageAt(dir, TOOL);
    expect(was?.title).toBe("Was");
    // The same length, written at once: only its words tell the two apart.
    write(dir, { [`${TOOL}/page.yaml`]: "title: Now\n" });
    expect(pageAt(dir, TOOL)?.title).toBe("Now");
    expect(pageAt(dir, TOOL)?.stamp).not.toBe(was?.stamp);
    rmSync(join(dir, TOOL, "page.yaml"));
    expect(pageAt(dir, TOOL)).toBeUndefined();
  });

  test("what is read can't be changed, since every reader shares it", () => {
    const dir = write(scratch(), { [`${TOOL}/page.yaml`]: "title: Tool\nfacts:\n  tags: [a]\n" });
    const facts = pageAt(dir, TOOL)?.facts as { tags: string[] };
    expect(() => facts.tags.push("b")).toThrow(TypeError);
    expect(pageAt(dir, TOOL)?.facts).toEqual({ tags: ["a"] });
  });

  test("a file that doesn't parse says why, and holds nothing where it can't be read at all", () => {
    const dir = write(scratch(), {
      [`${TOOL}/page.yaml`]: "title: [one\n",
      "blog/page.yaml": "title: *nowhere\n",
      "blog/media.yaml": "files: [one\n",
    });
    expect(pageAt(dir, TOOL)?.fault).toBeTruthy();
    expect(pageAt(dir, "blog")).toMatchObject({ doc: {}, title: "blog" });
    expect(recordIn(join(dir, "blog"))).toMatchObject({ files: [], data: {} });
    expect(recordIn(join(dir, "blog"))?.fault).toBeTruthy();
  });

  test("a media record gives its files; a page with none has no count", () => {
    const dir = write(scratch(), {
      "blog/media.yaml": "files:\n  - n: 1\n  - n: 2\n  - words\n",
      "blog/page.yaml": "title: Blog\n",
    });
    expect(picturesIn(join(dir, "blog"))).toBe(2);
    expect(picturesIn(join(dir, TOOL))).toBeUndefined();
  });

  test("the settings: none yet reads as no labels, and a change is seen", () => {
    const dir = scratch();
    expect(siteFileIn(dir).raw).toEqual({ labels: {} });
    expect(siteIn(dir)).toBe(siteIn(dir));
    write(dir, { "site.yaml": "labels:\n  orgs: [acme]\n" });
    expect(siteIn(dir).labels.get("orgs")?.values).toEqual(["acme"]);
  });
});
