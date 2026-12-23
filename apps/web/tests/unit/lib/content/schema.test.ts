// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
import {
  cpSync,
  type Dirent,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { parse, stringify } from "yaml";
import { content } from "../../../../src/lib/content";
import { readContent, readPages } from "../../../../src/lib/content/files";
import { COMING_SOON, ContentError } from "../../../../src/lib/content/load";
import * as fc from "fast-check";
import { photosSchema } from "../../../../src/lib/content/schema";
import { modelOf, readSiteFile } from "../../../../src/lib/content/short";
import { ALBUM, POST, PROJECT } from "@markurtz/content/kinds";

const copies: string[] = [];
afterEach(() => {
  for (const dir of copies.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A copy of src/content/ with one file changed, read the way the site reads it. */
const readWith = (file: string, change: (data: unknown) => unknown): (() => unknown) => {
  const root = mkdtempSync(join(tmpdir(), "content-"));
  copies.push(root);
  cpSync("src/content", root, { recursive: true });
  const path = join(root, file);
  writeFileSync(path, stringify(change(parse(readFileSync(path, "utf8")))));
  return () => readContent(root);
};

/** The ContentError a read throws. */
const errorOf = (read: () => unknown): ContentError => {
  try {
    read();
  } catch (error) {
    if (error instanceof ContentError) return error;
    throw error;
  }
  throw new Error("expected a ContentError");
};

/** A page with some keys changed. */
const changed =
  (fields: Record<string, unknown>) =>
  (data: unknown): unknown =>
    Object.assign({}, data, fields);

/** A page with some of its facts changed. */
const changedFacts =
  (fields: Record<string, unknown>) =>
  (data: unknown): unknown => {
    const page = data as { facts?: Record<string, unknown> };
    return { ...page, facts: Object.assign({}, page.facts, fields) };
  };

describe("content", { tags: ["smoke"] }, () => {
  test("the content as committed loads", () => {
    expect(content.software.length).toBeGreaterThan(0);
    expect(content.studio.length).toBeGreaterThan(0);
  });

  test("records come in their order, not in file-name order", () => {
    expect(content.roles.map((r) => r.order)).toEqual(content.roles.map((_, i) => i + 1));
    expect(content.roles[0]?.id).toBe("red-hat");
  });

  test("a record missing a required field fails and names the file and key", () => {
    const error = errorOf(
      readWith("professional/software/llm-compressor/page.yaml", changedFacts({ kind: undefined })),
    );
    expect(error.file).toMatch(/professional\/software\/llm-compressor\/page\.yaml$/);
    expect(error.message).toMatch(/facts\.kind/);
    // Software has a repository, or an owner when it has none; not both.
    const both = errorOf(
      readWith(
        "professional/software/llm-compressor/page.yaml",
        changedFacts({ owner: "vllm-project" }),
      ),
    );
    expect(both.message).toMatch(/a repo \(owner\/name on GitHub\), or an owner/);
    // A key the kind doesn't know is named where it is written.
    const unknown = errorOf(
      readWith("professional/software/llm-compressor/page.yaml", changedFacts({ nope: 1 })),
    );
    expect(unknown.message).toMatch(/facts\.nope: "nope" is not one of its keys/);
  });

  test("a label that site.yaml does not list fails", () => {
    const error = errorOf(
      readWith(
        "professional/speaking/genai-at-scale/page.yaml",
        changed({ tags: ["keynote-ish"] }),
      ),
    );
    expect(error.message).toMatch(/tags/);
  });

  test("an album file that lists its own photos fails: they are in its media record", () => {
    const error = errorOf(
      readWith(
        "studio/albums/antarctica/page.yaml",
        changedFacts({ photos: ["studio/albums/antarctica/01"] }),
      ),
    );
    expect(error.message).toMatch(/photos/);
  });

  test("an id among a page's keys fails: its folder names it", () => {
    const error = errorOf(
      readWith("professional/research/fp4-iclr-2026/page.yaml", changed({ id: "other-id" })),
    );
    expect(error.message).toMatch(/"id" is not a page key/);
  });

  test("two records with one order fail", () => {
    const error = errorOf(
      readWith("professional/experience/neural-magic/page.yaml", changed({ order: 1 })),
    );
    expect(error.message).toMatch(/both have order 1/);
  });

  test("a talk needs a recording, an event page or slides, and any one is enough", () => {
    const error = errorOf(
      readWith(
        "professional/speaking/genai-at-scale/page.yaml",
        changedFacts({ yt: undefined, event: undefined }),
      ),
    );
    expect(error.message).toContain("genai-at-scale: a talk needs a video (yt), an event page");
    expect(error.message).toContain("slides (a PDF synced to its media record)");
    const read = readWith(
      "professional/speaking/genai-at-scale/page.yaml",
      changedFacts({ yt: undefined, event: "https://example.com/event" }),
    )() as ReturnType<typeof readContent>;
    expect(read.talks.find((k) => k.id === "genai-at-scale")?.event).toBe(
      "https://example.com/event",
    );
  });

  test("a closed-source project may have no url", () => {
    const read = readWith(
      "professional/software/shops-by-aisle411/page.yaml",
      changedFacts({ url: undefined }),
    )() as ReturnType<typeof readContent>;
    const repo = read.software.find((r) => r.id === "shops-by-aisle411");
    expect(repo?.closed).toBe(true);
    expect(repo?.url).toBeUndefined();
  });

  test("a school's highlight that names no record fails", () => {
    const error = errorOf(
      readWith(
        "professional/experience/washu/page.yaml",
        changedFacts({ built: ["/lab/projects/no-such-project"] }),
      ),
    );
    expect(error.message).toContain('washu: no project "no-such-project"');
  });

  test("an archived post has no url, and a post with neither fails", () => {
    const file =
      "blog/posts/2025-11-speculators-standardized-production-ready-speculative-decoding/page.yaml";
    expect(errorOf(readWith(file, changedFacts({ archived: true }))).message).toMatch(
      /archived: true/,
    );
    const read = readWith(file, changedFacts({ url: undefined, archived: true }))() as ReturnType<
      typeof readContent
    >;
    expect(read.posts.find((p) => p.title.startsWith("Speculators"))?.archived).toBe(true);
  });

  test("an external post without a url fails and names its file", () => {
    const error = errorOf(
      readWith(
        "blog/posts/2025-11-speculators-standardized-production-ready-speculative-decoding/page.yaml",
        changedFacts({ url: undefined }),
      ),
    );
    expect(error.message).toContain(
      "blog/posts/2025-11-speculators-standardized-production-ready-speculative-decoding/page.yaml",
    );
    expect(error.message).toMatch(/url/);
  });
});

/** A copy of src/content/ to change by hand. */
const copyOf = (): string => {
  const root = mkdtempSync(join(tmpdir(), "content-"));
  copies.push(root);
  cpSync("src/content", root, { recursive: true });
  return root;
};

describe("adding content needs no code", { tags: ["sanity"] }, () => {
  test("a new record file joins its collection in order", () => {
    const root = copyOf();
    const bench = readFileSync(join(root, "lab/projects/entryway-bench/page.yaml"), "utf8");
    mkdirSync(join(root, "lab/projects/test-stool"));
    writeFileSync(
      join(root, "lab/projects/test-stool/page.yaml"),
      bench.replace(/^title: .*$/m, "title: Test stool").replace(/^order: .*$/m, "order: 999"),
    );
    const read = readContent(root);
    expect(read.projects.at(-1)?.slug).toBe("test-stool");
  });

  test("a new post file joins the list by date", () => {
    const root = copyOf();
    const post = parse(
      readFileSync(
        join(
          root,
          "blog/posts/2025-11-speculators-standardized-production-ready-speculative-decoding/page.yaml",
        ),
        "utf8",
      ),
    ) as Record<string, unknown>;
    mkdirSync(join(root, "blog/posts/2099-01-a-test-post"));
    writeFileSync(
      join(root, "blog/posts/2099-01-a-test-post/page.yaml"),
      stringify({ ...post, title: "A test post", date: "2099-01-01" }),
    );
    expect(readContent(root).posts[0]).toMatchObject({ title: "A test post", order: 1 });
  });
});

describe("page files", { tags: ["sanity"] }, () => {
  test("every page file is read and checked", () => {
    expect(readPages().map((p) => p.id)).toContain("en/about");
  });

  test("an unknown key names the file and the key", () => {
    const root = copyOf();
    const file = join(root, "about/page.yaml");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace("title: About", "title: About\nheadline: Hi"),
    );
    const error = errorOf(() => readPages(root));
    expect(error.message).toContain("about/page.yaml");
    expect(error.message).toMatch(/headline: "headline" is not a page key/);
  });

  test("a page without its page.yaml says so", () => {
    const root = copyOf();
    rmSync(join(root, "about/page.yaml"));
    expect(errorOf(() => readPages(root)).message).toMatch(/the page has no page\.yaml/);
  });
});

/** The example post's page document with another date. */
const examplePost = (date: string): string =>
  readFileSync("src/content/blog/posts/_example/page.yaml", "utf8").replace(
    /^date: .*$/m,
    `date: ${date}`,
  );

describe("hosted posts", { tags: ["sanity"] }, () => {
  test("the template folder is never read", () => {
    expect(content.posts.some((p) => p.title.startsWith("A post's title"))).toBe(false);
  });

  test("a new post folder joins the list by date, with its slug from the folder", () => {
    const root = copyOf();
    mkdirSync(join(root, "blog/posts/2026-12-new-bench"), { recursive: true });
    writeFileSync(join(root, "blog/posts/2026-12-new-bench/page.yaml"), examplePost("2099-01-01"));
    const first = readContent(root).posts[0];
    expect(first).toMatchObject({ hosted: true, slug: "new-bench", order: 1 });
  });

  test("a post's bad front matter names its file and key", () => {
    const root = copyOf();
    mkdirSync(join(root, "blog/posts/2026-12-bad"), { recursive: true });
    writeFileSync(
      join(root, "blog/posts/2026-12-bad/page.yaml"),
      examplePost("2026-12-01").replace("  read: 4", "  read: four"),
    );
    const error = errorOf(() => readContent(root));
    expect(error.message).toContain("blog/posts/2026-12-bad/page.yaml");
    expect(error.message).toMatch(/facts\.read/);
  });

  test.each([
    [
      "a year alone",
      (t: string) => t.replace(/^date: .*$/m, "date: 2023"),
      /date: one day, such as 2025-06-20/,
    ],
    [
      "a span",
      (t: string) => t.replace(/^date: (.*)$/m, "date: $1\nuntil: 2026-12-09"),
      /until: a post is dated one day/,
    ],
  ])("a post's date is one day, not %s", (_, edit, message) => {
    const root = copyOf();
    mkdirSync(join(root, "blog/posts/2026-12-odd"), { recursive: true });
    writeFileSync(join(root, "blog/posts/2026-12-odd/page.yaml"), edit(examplePost("2026-12-01")));
    expect(errorOf(() => readContent(root)).message).toMatch(message);
  });
});

describe("images and public/", { tags: ["sanity"] }, () => {
  test("a real file without alt text fails and names its key", () => {
    const error = errorOf(
      readWith("photos.yaml", (data) => {
        const media = data as { images: Record<string, unknown>[] };
        media.images = media.images.map((m) =>
          m["key"] === "site/avatar" ? { ...m, alt: undefined } : m,
        );
        return media;
      }),
    );
    expect(error.message).toMatch(/photos\.yaml/);
    expect(error.message).toMatch(/alt/);
  });

  test("a real file without a license fails", () => {
    const error = errorOf(
      readWith("photos.yaml", (data) => {
        const media = data as { images: Record<string, unknown>[] };
        media.images = media.images.map((m) =>
          m["key"] === "site/avatar" ? { ...m, license: undefined } : m,
        );
        return media;
      }),
    );
    expect(error.message).toMatch(/license/);
  });

  test("a site photo with tags fails: only items' files carry tags", () => {
    const error = errorOf(
      readWith("photos.yaml", (data) => {
        const media = data as { images: Record<string, unknown>[] };
        media.images = media.images.map((m) =>
          m["key"] === "site/avatar" ? { ...m, tags: { what: ["unicorn"] } } : m,
        );
        return media;
      }),
    );
    expect(error.message).toMatch(/tags/);
  });

  test("every real image has alt text and a license", () => {
    for (const m of [...content.media.images, ...content.media.films].filter((i) => !i.placeholder))
      expect([m.key, Boolean(m.alt && m.license)]).toEqual([m.key, true]);
  });

  test("papers and slides the site hosts are PDFs on the media host, from their records", () => {
    const hosted = [
      ...content.research.flatMap((p) => (p.pdf ? [p.pdf] : [])),
      ...content.talks.flatMap((t) => (t.slides ? [t.slides] : [])),
    ];
    expect(hosted.length).toBeGreaterThan(0);
    for (const u of hosted)
      expect(u).toMatch(/^https?:\/\/[^/]+\/professional\/.+\/\d{2,}\/[0-9a-f]{8}\/[\w.-]+\.pdf$/);
  });

  test("public/ holds only files that need a fixed address", () => {
    const FIXED =
      /^(?:favicon\.(?:ico|svg)|apple-touch-icon\.png|site\.webmanifest|icons\/[\w-]+\.(?:png|svg)|og\/[\w-]+\.png)$/;
    const files = (readdirSync("public", { recursive: true, withFileTypes: true }) as Dirent[])
      .filter((f) => f.isFile())
      .map((f) => relative("public", join(f.parentPath, f.name)));
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((f) => !FIXED.test(f))).toEqual([]);
  });

  test("an album with nothing uploaded shows one coming-soon placeholder and no film", () => {
    expect(
      content.studio.filter((s) => s.photos.includes(COMING_SOON) && s.photos.length !== 1),
    ).toEqual([]);
    expect(content.studio.find((s) => s.slug === "brazil-2025")?.photos).toEqual([COMING_SOON]);
    expect(content.studio.find((s) => s.slug === "brazil-2025")?.film).toBeUndefined();
  });

  test("a Lab project needs a build, a design or code", () => {
    const root = copyOf();
    const file = join(root, "lab/projects/pet-shelf/page.yaml");
    writeFileSync(file, readFileSync(file, "utf8").replace(/^  build:.*\n(?:   .*\n)*/m, ""));
    expect(() => readContent(root)).toThrow(
      /pet-shelf\/page\.yaml[\s\S]*needs a build, a design or code/,
    );
  });
});

describe("field rules", { tags: ["sanity"] }, () => {
  const site = readSiteFile("src/content");
  /** A hosted post dated as given, read as the site reads it. */
  const post = (date: unknown) => {
    try {
      const page = modelOf(
        "page.yaml",
        { title: "A post", date, facts: { section: "professional", sub: "software" } },
        POST,
        site,
      );
      return { success: true as const, data: page as { date: string } };
    } catch {
      return { success: false as const };
    }
  };

  test("a date YAML read as a Date comes back as YYYY-MM-DD (fast-check)", () => {
    fc.assert(
      fc.property(
        fc.date({ min: new Date("1990-01-01"), max: new Date("2100-12-31"), noInvalidDate: true }),
        (d) => {
          const result = post(d);
          expect(result.success && result.data.date).toBe(d.toISOString().slice(0, 10));
        },
      ),
    );
  });

  test("any other date shape fails (fast-check)", () => {
    fc.assert(
      fc.property(
        fc.string().filter((s) => !/^\d{4}-\d{2}-\d{2}$/.test(s)),
        (s) => {
          expect(post(s).success).toBe(false);
        },
      ),
    );
  });

  test.each([
    ["a bad key", { key: "Studio/A B" }, "key"],
    ["an item's key", { key: "studio/albums/antarctica/01" }, "key"],
    [
      "a preview that isn't a WebP data URI",
      { preview: "data:image/png;base64,UklGRg==" },
      "preview",
    ],
    [
      "a preview over 600 bytes",
      { preview: `data:image/webp;base64,${"A".repeat(804)}` },
      "preview",
    ],
    ["no preview on a real photo", { preview: undefined }, "preview"],
  ])("a site photo with %s fails at %s", (_name, fields, path) => {
    const result = photosSchema.safeParse({ images: [{ ...sitePhoto(), ...fields }] });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path.slice(2).join("."))).toContain(path);
  });

  test.each([
    [`${"A".repeat(800)}`, true],
    [`${"A".repeat(798)}==`, true],
    [`${"A".repeat(799)}=`, true],
    [`${"A".repeat(802)}==`, false],
    [`${"A".repeat(803)}=`, false],
  ])("a preview of base64 %#, padding counted, fits in 600 bytes: %s", (b64, ok) => {
    const images = [{ ...sitePhoto(), preview: `data:image/webp;base64,${b64}` }];
    expect(photosSchema.safeParse({ images }).success).toBe(ok);
  });

  test("a placeholder needs no preview, alt text or license", () => {
    const images = [{ key: "site/soon", width: 8, height: 5, widths: [8], placeholder: true }];
    expect(photosSchema.safeParse({ images }).success).toBe(true);
  });

  test("an album or project file that keeps retired photo numbers fails: records keep them", () => {
    expect(() => modelOf("page.yaml", { ...readStudio(), retired: [3] }, ALBUM, site)).toThrow(
      /retired/,
    );
    expect(() => modelOf("page.yaml", { ...readProject(), retired: [2] }, PROJECT, site)).toThrow(
      /retired/,
    );
    // As written, both are fine.
    expect(modelOf("page.yaml", readStudio(), ALBUM, site)["title"]).toBe(
      "Silence at the Bottom of the World",
    );
    expect(modelOf("page.yaml", readProject(), PROJECT, site)["title"]).toBeTruthy();
  });
});

/** A site photo kept in the repo, as photos.yaml holds one. */
const sitePhoto = (): Record<string, unknown> => ({
  key: "site/avatar",
  width: 400,
  height: 400,
  widths: [400],
  alt: "Mark Kurtz",
  license: "All rights reserved",
  preview: "data:image/webp;base64,UklGRg==",
});

/** A committed project's page document. */
const readProject = (): Record<string, unknown> =>
  parse(readFileSync("src/content/lab/projects/entryway-bench/page.yaml", "utf8")) as Record<
    string,
    unknown
  >;

/** The first committed album's page document. */
const readStudio = (): Record<string, unknown> =>
  parse(readFileSync("src/content/studio/albums/antarctica/page.yaml", "utf8")) as Record<
    string,
    unknown
  >;

describe("labels and settings", { tags: ["sanity"] }, () => {
  test("a record with a label the site's lists don't have is refused, naming site.yaml", () => {
    const studio = readStudio() as { facts: Record<string, unknown> };
    expect(() =>
      modelOf(
        "page.yaml",
        { ...studio, facts: { ...studio.facts, region: "nope" } },
        ALBUM,
        readSiteFile("src/content"),
      ),
    ).toThrow(`facts.region: unknown studio.region label "nope"; add it to site.yaml's labels`);
  });

  test("a site.yaml that isn't YAML fails, naming it", () => {
    const root = copyOf();
    writeFileSync(join(root, "site.yaml"), "labels: [\n");
    expect(errorOf(() => readSiteFile(root)).file).toMatch(/site\.yaml$/);
  });

  test("a role that lists something it built at an address of no such kind fails", () => {
    const read = readWith("professional/experience/red-hat/page.yaml", (data) => {
      const page = data as { facts: Record<string, unknown> };
      return { ...page, facts: { ...page.facts, built: ["/studio/albums/antarctica"] } };
    });
    expect(errorOf(read).message).toMatch(
      /facts\.built: \/studio\/albums\/antarctica is no software, paper, talk or project/,
    );
  });

  test("a photos.yaml that isn't YAML fails, naming it", () => {
    const root = copyOf();
    writeFileSync(join(root, "photos.yaml"), "images: [\n");
    expect(errorOf(() => readContent(root)).file).toMatch(/photos\.yaml$/);
  });
});
