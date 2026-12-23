// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Reading content files outside Astro: bad YAML and bad front matter name their file (content map
// rows 9 to 12).
// @vitest-environment node
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import {
  CONTENT_DIR,
  DOCUMENT_SCHEMAS,
  documentEntry,
  hostedFolders,
  readCollections,
  readContent,
  readHosted,
  readLabels,
  readPages,
  readRecords,
} from "../../../../src/lib/content/files";
import { ContentError } from "../../../../src/lib/content/load";
import { readFolders, readSiteFile } from "../../../../src/lib/content/short";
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
    writeFileSync(join(root, "toolkit", "page.yaml"), "just text\n");
    expect(() => readCollections(root)).toThrow(
      /toolkit\/page\.yaml is not valid:\n {2}- the file: /,
    );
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
      "title: A post\ndate: 2026-02-01\nfacts:\n  section: professional\n  sub: software\nbody:\n  - text: Hello.\n",
    );
    writeFileSync(join(posts, "_template", "page.yaml"), "{}\n");
    const folders = hostedFolders(root);
    expect(folders).toContain("2026-02-a-post");
    expect(folders.filter((f) => f.startsWith("_") || f === "2026-03-empty")).toEqual([]);
    expect(readHosted(root).find((p) => p.id === "2026-02-a-post")).toEqual(
      buildHostedEntry("2026-02-a-post", {
        blocks: [{ id: "words-b1", type: "text", text: "Hello." }],
      }),
    );
    expect(readContent(root).posts.find((p) => p.hosted && p.slug === "a-post")).toMatchObject({
      slug: "a-post",
      order: 1,
    });
  });

  test("a post with no body has no words; a content folder with no blog/posts/ has no hosted posts", () => {
    const root = copy();
    const post = join(root, "blog", "posts", "2026-02-a-post");
    mkdirSync(post, { recursive: true });
    writeFileSync(
      join(post, "page.yaml"),
      "title: A post\ndate: 2026-02-01\nfacts:\n  section: professional\n  sub: software\n",
    );
    expect(readHosted(root).find((p) => p.id === "2026-02-a-post")?.data.blocks).toEqual([]);
    rmSync(join(root, "blog"), { recursive: true });
    expect(hostedFolders(root)).toEqual([]);
  });
});

describe("readRecords", { tags: ["sanity"] }, () => {
  test("a content folder with no media records has none", () => {
    expect(readRecords(tempDir())).toEqual([]);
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

/** Reads YAML, but gives guidellm's page a status label site.yaml doesn't have. */
const badGuidellm = (text: string): unknown =>
  text.startsWith("title: guidellm\n")
    ? { title: "guidellm", facts: { status: "Nope" } }
    : parse(text);

describe("readFolders", { tags: ["sanity"] }, () => {
  test("given somewhere to hand them, a page that fails is handed on and left out", () => {
    const failed: [string, string][] = [];
    const read = readFolders(
      CONTENT_DIR,
      "professional/software",
      ["software"],
      readSiteFile(CONTENT_DIR),
      badGuidellm,
      (error, id) => failed.push([id, error.file]),
    );
    expect(failed).toEqual([
      ["guidellm", `${CONTENT_DIR}/professional/software/guidellm/page.yaml`],
    ]);
    expect(read.map((f) => f.id)).not.toContain("guidellm");
    expect(read.length).toBeGreaterThan(0);
    // Without, the page fails the kind.
    expect(() =>
      readFolders(
        CONTENT_DIR,
        "professional/software",
        ["software"],
        readSiteFile(CONTENT_DIR),
        badGuidellm,
      ),
    ).toThrow(ContentError);
  });

  test("a problem other than the content's own is never swallowed", () => {
    // No kind is named "nowhere": a bug in the caller, not in the page.
    expect(() =>
      readFolders(
        CONTENT_DIR,
        "professional/software",
        ["nowhere"],
        readSiteFile(CONTENT_DIR),
        undefined,
        () => undefined,
      ),
    ).toThrow('no kind "nowhere"');
  });

  test("a kind's folder the content folder doesn't have holds no pages", () => {
    expect(readFolders(CONTENT_DIR, "nowhere", ["software"], readSiteFile(CONTENT_DIR))).toEqual(
      [],
    );
  });
});
