// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Reading content files outside Astro: bad YAML and bad front matter name their file (content map
// rows 9 to 12).
// @vitest-environment node
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { useTranslations } from "../../../../src/i18n/utils";
import { CONTENT_DIR, readContent, readLabels } from "../../../../src/lib/content/files";
import { ContentError } from "../../../../src/lib/content/problems";
import { readFolders, readSiteFile } from "../../../../src/lib/content/short";
import { dirOf } from "@markurtz/content/kinds";
import { SITE_NAME } from "@markurtz/content/site";
import { tempDir } from "@markurtz/testing/fs";
import { contentCopy } from "../../../helpers/content-copy";
import { buildHostedEntry } from "../../../helpers/builders";

/** A copy of src/content/ to break. */
const copy = contentCopy;

describe("readLabels and readContent", { tags: ["sanity"] }, () => {
  test("a YAML syntax error names the file", () => {
    const root = copy();
    mkdirSync(join(root, "professional", "software", "broken"));
    writeFileSync(
      join(root, "professional", "software", "broken", "page.yaml"),
      "title: [unclosed\n",
    );
    expect(() => readContent(root)).toThrow(ContentError);
    expect(() => readContent(root)).toThrow(
      `${root}/professional/software/broken/page.yaml is not valid`,
    );
  });

  test("a document that is wrong as a whole names the file itself", () => {
    const root = copy();
    writeFileSync(join(root, "toolkit", "page.yaml"), "just text\n");
    expect(() => readContent(root)).toThrow(/toolkit\/page\.yaml is not valid:\n {2}- the file: /);
  });

  test("the labels are read and checked", () => {
    expect(readLabels().posts.section).toContain("professional");
  });
});

/** A kind's page documents, by folder, as every reader of the content reads them. */
const pagesIn = (root: string, kind: string) =>
  readFolders(root, dirOf(kind), [kind], readSiteFile(root)).map(({ id, page }) => ({
    id,
    data: page,
  }));

describe("hosted posts", { tags: ["sanity"] }, () => {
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
    const folders = pagesIn(root, "post").map((p) => p.id);
    expect(folders).toContain("2026-02-a-post");
    expect(folders.filter((f) => f.startsWith("_") || f === "2026-03-empty")).toEqual([]);
    expect(pagesIn(root, "post").find((p) => p.id === "2026-02-a-post")).toEqual(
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
    expect(pagesIn(root, "post").find((p) => p.id === "2026-02-a-post")?.data.blocks).toEqual([]);
    rmSync(join(root, "blog"), { recursive: true });
    expect(pagesIn(root, "post")).toEqual([]);
  });
});

describe("media records", { tags: ["sanity"] }, () => {
  test("a content folder with no media records has none", () => {
    // No entry of any kind: only what every reading needs, the site file and two pages' facts.
    const files = [SITE_NAME, "toolkit/page.yaml", "accessibility/page.yaml"];
    const root = tempDir(
      Object.fromEntries(files.map((f) => [f, readFileSync(join(CONTENT_DIR, f), "utf8")])),
    );
    expect(readContent(root).records.size).toBe(0);
  });

  test("only a page folder's media.yaml is one: any other file, or one elsewhere, is left alone", () => {
    const root = copy();
    const of = (): string[] => [...readContent(root).records.keys()];
    const before = of();
    expect(before.length).toBeGreaterThan(0);
    writeFileSync(join(root, "lab", "projects", "couches", "old-media.yaml"), "not: a record\n");
    expect(of()).toEqual(before);
  });
});

describe("readContent", { tags: ["smoke"] }, () => {
  test("the committed content loads and is put together", () => {
    const c = readContent();
    expect(c.software.length).toBeGreaterThan(0);
    expect(c.site.name).toBeTruthy();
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

/** A copy of src/content/ with one project's page document written as given. */
const withProject = (slug: string, text: string): string => {
  const root = copy();
  mkdirSync(join(root, "lab", "projects", slug));
  writeFileSync(join(root, "lab", "projects", slug, "page.yaml"), text);
  return root;
};

/** A project's page document: its keys, its facts, then its words as the first text row. */
const projectFile = (facts: string, intro = ""): string =>
  `title: A stool\nsummary: A stool.\ndate: 2024\ntags: []\nfacts:\n  type: woodworking\n${facts.replace(/^/gm, "  ")}\n${
    intro
      ? `body:\n  - text: |\n${intro.trim().replace(/^/gm, "      ").replace(/^ +$/gm, "")}\n`
      : ""
  }`;

describe("project files", { tags: ["sanity"] }, () => {
  const t = useTranslations();
  test("every project is a folder named after its slug, its intro its body", () => {
    const projects = pagesIn(CONTENT_DIR, "project");
    expect(projects.length).toBeGreaterThan(0);
    expect(readContent().projects.map((p) => p.slug)).toEqual(
      expect.arrayContaining(projects.map((p) => p.id)),
    );
    const couches = projects.find((p) => p.id === "couches");
    expect(couches?.data["intro"]).toMatch(/^I started from IKEA couches/);
  });

  test("a project's body is its first part's words", () => {
    const w = readContent().projects.find((p) => p.slug === "entertainment-center");
    expect(w?.sub).toBe("builds");
    expect(w?.text).toMatch(/^My landlord said no/);
    expect(w?.materials).toBe("SPF lumber, refinished; plywood; angled metal bars");
    expect(w?.ext?.label).toBe("Watch the time-lapse on Reddit");
  });

  test("a project with no words has no text", () => {
    const w = readContent().projects.find((p) => p.slug === "pyro-board");
    expect(w?.text).toBeUndefined();
  });

  test("a new file joins with its words split by part", () => {
    const root = withProject(
      "stool",
      projectFile(
        "build:\n  materials: Oak\ndesign:\n  plans: soon",
        `\nI built it.\n\n## ${t("lab.about.designs")}\n\nThe plans are *simple*.\n`,
      ),
    );
    const parts = readContent(root).projects.filter((p) => p.slug === "stool");
    expect(parts.map((p) => [p.sub, p.text])).toEqual([
      ["builds", "I built it."],
      ["designs", "The plans are *simple*."],
    ]);
  });

  test.each([
    [
      "a part's words as a field",
      "build:\n  text: Built.",
      /facts\.build\.text: "text" is not one of its keys/,
    ],
    [
      "a slug among its keys",
      "slug: stool\nbuild: {}",
      /facts\.slug: "slug" is not one of its keys/,
    ],
    [
      "an unknown field",
      "build: {}\nlicense: MIT",
      /facts\.license: "license" is not one of its keys/,
    ],
    ["a priority that isn't 1, 2 or 3", "priority: 4\nbuild: {}", /priority/],
    ["no part", "priority: 1", /needs a build, a design or code/],
  ])("%s fails the build, naming the file", (_what, facts, message) => {
    const root = withProject("stool", projectFile(facts));
    expect(() => readContent(root)).toThrow(/projects\/stool\/page\.yaml is not valid/);
    expect(() => readContent(root)).toThrow(message);
  });

  test("a page document that isn't keys fails the build, naming it", () => {
    const root = withProject("stool", "Just words.\n");
    expect(() => readContent(root)).toThrow(/stool\/page\.yaml is not valid/);
  });

  test("a heading that isn't a later part's fails the build, naming the file", () => {
    const root = copy();
    mkdirSync(join(root, "lab", "projects", "stool"));
    writeFileSync(
      join(root, "lab", "projects", "stool", "page.yaml"),
      "title: A stool\nsummary: A stool.\ndate: 2024\ntags: []\nfacts:\n  type: woodworking\n  build: {}\nbody:\n  - text: |\n      Built.\n\n      ## Extras\n\n      More.\n",
    );
    expect(() => readContent(root)).toThrow(/src\/content\/lab\/projects\/ is not valid/);
    expect(() => readContent(root)).toThrow(
      /stool\/page\.yaml: intro: "## Extras" isn't a heading/,
    );
  });
});
