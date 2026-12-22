// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Reading content files outside Astro: bad YAML and bad front matter name their file (content map
// rows 9 to 12).
// @vitest-environment node
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  DOCUMENT_SCHEMAS,
  documentEntry,
  hostedFolders,
  readCollections,
  readContent,
  readHosted,
  readLabels,
  readPages,
  readRecords,
  splitPage,
} from "../../../../src/lib/content/files";
import { ContentError } from "../../../../src/lib/content/load";
import { tempDir } from "@markurtz/testing/fs";
import { buildHostedEntry } from "../../../helpers/builders";

/** A copy of src/content/ to break. */
const copy = (): string => {
  const root = tempDir();
  cpSync("src/content", root, { recursive: true });
  return root;
};

describe("documentEntry", { tags: ["sanity"] }, () => {
  test("a single document is one entry named after its file", () => {
    expect(documentEntry("toolkit")("a: 1\n")).toEqual({ toolkit: { a: 1 } });
    expect(Object.keys(DOCUMENT_SCHEMAS)).toEqual(["labels", "toolkit", "accessibility", "photos"]);
  });
});

describe("readLabels and readCollections", { tags: ["sanity"] }, () => {
  test("a YAML syntax error names the file", () => {
    const root = copy();
    mkdirSync(join(root, "professional", "software", "broken"));
    writeFileSync(
      join(root, "professional", "software", "broken", "page.yaml"),
      "title: [unclosed\n",
    );
    expect(() => readCollections(root)).toThrow(ContentError);
    expect(() => readCollections(root)).toThrow(
      `${root}/professional/software/broken/page.yaml is not valid`,
    );
  });

  test("a document that is wrong as a whole names the file itself", () => {
    const root = copy();
    writeFileSync(join(root, "toolkit.yaml"), "just text\n");
    expect(() => readCollections(root)).toThrow(/toolkit\.yaml is not valid:\n {2}- the file: /);
  });

  test("the labels are read and checked", () => {
    expect(readLabels().posts.section).toContain("professional");
  });
});

describe("hostedFolders", { tags: ["sanity"] }, () => {
  test("a hosted post's folder is read, and a template's or one with no page.yaml is not", () => {
    const root = copy();
    const posts = join(root, "blog", "posts");
    const post = join(posts, "2026-02-a-post");
    for (const dir of [post, join(posts, "_template"), join(posts, "2026-03-empty")])
      mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(post, "page.yaml"),
      "title: A post\ndate: 2026-02-01\nfacts:\n  section: professional\n  sub: software\n",
    );
    writeFileSync(join(post, "body.md"), "Hello.\n");
    writeFileSync(join(posts, "_template", "page.yaml"), "{}\n");
    const folders = hostedFolders(root);
    expect(folders).toContain("2026-02-a-post");
    expect(folders.filter((f) => f.startsWith("_") || f === "2026-03-empty")).toEqual([]);
    expect(readHosted(root).find((p) => p.id === "2026-02-a-post")).toEqual({
      ...buildHostedEntry("2026-02-a-post"),
      body: "Hello.\n",
    });
    expect(readContent(root).posts.find((p) => p.hosted && p.slug === "a-post")).toMatchObject({
      slug: "a-post",
      order: 1,
    });
  });

  test("a post with no body.md has no words; a content folder with no blog/posts/ has no hosted posts", () => {
    const root = copy();
    const post = join(root, "blog", "posts", "2026-02-a-post");
    mkdirSync(post, { recursive: true });
    writeFileSync(
      join(post, "page.yaml"),
      "title: A post\ndate: 2026-02-01\nfacts:\n  section: professional\n  sub: software\n",
    );
    expect(readHosted(root).find((p) => p.id === "2026-02-a-post")?.body).toBe("");
    rmSync(join(root, "blog"), { recursive: true });
    expect(hostedFolders(root)).toEqual([]);
  });
});

describe("readRecords", { tags: ["sanity"] }, () => {
  test("a content folder with no media records has none", () => {
    expect(readRecords(tempDir())).toEqual([]);
  });
});

describe("splitPage", { tags: ["sanity"] }, () => {
  test.each([
    ["---\ntitle: A\n---\nBody\n", { data: { title: "A" }, body: "Body\n" }],
    ["---\ntitle: A\n---", { data: { title: "A" }, body: "" }],
    ["---\r\ntitle: A\r\n---\r\nBody\r\n", { data: { title: "A" }, body: "Body\r\n" }],
  ])("%j splits", (text, want) => {
    expect(splitPage("a.md", text)).toEqual(want);
  });

  test.each([
    [
      "no front matter",
      "Just text",
      /a\.md is not valid:\n {2}- the file: no front matter between --- lines/,
    ],
    ["bad YAML", "---\ntitle: [\n---\n", /a\.md is not valid:\n {2}- /],
  ])("%s names the file", (_name, text, message) => {
    expect(() => splitPage("a.md", text)).toThrow(message);
  });
});

describe("readContent", { tags: ["smoke"] }, () => {
  test("the committed content loads and is put together", () => {
    const c = readContent();
    expect(c.software.length).toBeGreaterThan(0);
    expect(c.site.name).toBeTruthy();
    expect(readPages().some((p) => p.id === "en/about")).toBe(true);
  });
});
