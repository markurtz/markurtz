// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
import {
  cpSync,
  existsSync,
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
import { readLabels } from "../../../../src/lib/content/files";
import { HOSTED_PAPER, mediaSchema, schemasFor } from "../../../../src/lib/content/schema";
import { buildImage, buildPost, buildRepo } from "../../../helpers/builders";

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

/** A record with some fields changed. */
const changed =
  (fields: Record<string, unknown>) =>
  (data: unknown): unknown =>
    Object.assign({}, data, fields);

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
    const error = errorOf(readWith("software/llm-compressor.yaml", changed({ desc: undefined })));
    expect(error.file).toMatch(/software\/llm-compressor\.yaml$/);
    expect(error.message).toMatch(/desc/);
  });

  test("a label that labels.yaml does not list fails", () => {
    const error = errorOf(
      readWith("talks/genai-at-scale.yaml", changed({ tags: ["keynote-ish"] })),
    );
    expect(error.message).toMatch(/tags/);
  });

  test("a work that names a photo media.yaml does not list fails", () => {
    const error = errorOf(
      readWith("studio/antarctica.yaml", changed({ photos: ["missing-photo"] })),
    );
    expect(error.message).toMatch(/missing-photo/);
  });

  test("a file named differently from its record's id fails", () => {
    const error = errorOf(readWith("research/fp4-iclr-2026.yaml", changed({ id: "other-id" })));
    expect(error.message).toMatch(/name the file after it/);
  });

  test("two records with one order fail", () => {
    const error = errorOf(readWith("roles/neural-magic.yaml", changed({ order: 1 })));
    expect(error.message).toMatch(/both have order 1/);
  });

  test("a talk needs a recording or an event page, and either one is enough", () => {
    const error = errorOf(
      readWith("talks/genai-at-scale.yaml", changed({ yt: undefined, event: undefined })),
    );
    expect(error.message).toContain("talks/genai-at-scale.yaml");
    expect(error.message).toMatch(/a video \(yt\), an event page \(event\) or slides/);
    const read = readWith(
      "talks/genai-at-scale.yaml",
      changed({ yt: undefined, event: "https://example.com/event" }),
    )() as ReturnType<typeof readContent>;
    expect(read.talks.find((k) => k.id === "genai-at-scale")?.event).toBe(
      "https://example.com/event",
    );
  });

  test("a closed-source project without a url fails", () => {
    const error = errorOf(readWith("software/shops-by-aisle411.yaml", changed({ url: undefined })));
    expect(error.message).toContain("software/shops-by-aisle411.yaml");
    expect(error.message).toMatch(/closed-source project needs a url/);
  });

  test("an archived post has no url, and a post with neither fails", () => {
    const file =
      "posts/2025-11-speculators-standardized-production-ready-speculative-decoding.yaml";
    expect(errorOf(readWith(file, changed({ archived: true }))).message).toMatch(/archived: true/);
    const read = readWith(file, changed({ url: undefined, archived: true }))() as ReturnType<
      typeof readContent
    >;
    expect(read.posts.find((p) => p.title.startsWith("Speculators"))?.archived).toBe(true);
  });

  test("an external post without a url fails and names its file", () => {
    const error = errorOf(
      readWith(
        "posts/2025-11-speculators-standardized-production-ready-speculative-decoding.yaml",
        changed({ url: undefined }),
      ),
    );
    expect(error.message).toContain(
      "posts/2025-11-speculators-standardized-production-ready-speculative-decoding.yaml",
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
    const bench = readFileSync(join(root, "projects/entryway-bench.md"), "utf8");
    writeFileSync(
      join(root, "projects/test-stool.md"),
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
          "posts/2025-11-speculators-standardized-production-ready-speculative-decoding.yaml",
        ),
        "utf8",
      ),
    ) as Record<string, unknown>;
    writeFileSync(
      join(root, "posts/2099-01-a-test-post.yaml"),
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
    const file = join(root, "pages/en/about.md");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace("title: About", "title: About\nheadline: Hi"),
    );
    const error = errorOf(() => readPages(root));
    expect(error.message).toContain("pages/en/about.md");
    expect(error.message).toMatch(/headline/);
  });

  test("a file without front matter says so", () => {
    const root = copyOf();
    writeFileSync(join(root, "pages/en/about.md"), "Just prose.\n");
    expect(errorOf(() => readPages(root)).message).toMatch(/front matter/);
  });
});

/** The example post with another date. */
const examplePost = (date: string): string =>
  readFileSync("src/content/posts/_example/index.mdx", "utf8").replace(
    /^date: .*$/m,
    `date: ${date}`,
  );

describe("hosted posts", { tags: ["sanity"] }, () => {
  test("the template folder is never read", () => {
    expect(content.posts.some((p) => p.title.startsWith("A post's title"))).toBe(false);
  });

  test("a new post folder joins the list by date, with its slug from the folder", () => {
    const root = copyOf();
    mkdirSync(join(root, "posts/2026-12-new-bench"), { recursive: true });
    writeFileSync(join(root, "posts/2026-12-new-bench/index.mdx"), examplePost("2099-01-01"));
    const first = readContent(root).posts[0];
    expect(first).toMatchObject({ hosted: true, slug: "new-bench", order: 1 });
  });

  test("a post's bad front matter names its file and key", () => {
    const root = copyOf();
    mkdirSync(join(root, "posts/2026-12-bad"), { recursive: true });
    writeFileSync(
      join(root, "posts/2026-12-bad/index.mdx"),
      examplePost("2026-12-01").replace("lang: en", "lang: fr"),
    );
    const error = errorOf(() => readContent(root));
    expect(error.message).toContain("posts/2026-12-bad/index.mdx");
    expect(error.message).toMatch(/lang/);
  });
});

describe("images and public/", { tags: ["sanity"] }, () => {
  test("a real file without alt text fails and names its key", () => {
    const error = errorOf(
      readWith("media.yaml", (data) => {
        const media = data as { images: Record<string, unknown>[] };
        media.images = media.images.map((m) =>
          m["key"] === "site/avatar" ? { ...m, alt: undefined } : m,
        );
        return media;
      }),
    );
    expect(error.message).toMatch(/media\.yaml/);
    expect(error.message).toMatch(/alt/);
  });

  test("a real file without a license fails", () => {
    const error = errorOf(
      readWith("media.yaml", (data) => {
        const media = data as { images: Record<string, unknown>[] };
        media.images = media.images.map((m) =>
          m["key"] === "site/avatar" ? { ...m, license: undefined } : m,
        );
        return media;
      }),
    );
    expect(error.message).toMatch(/license/);
  });

  test("a tag not in its group's list fails and names it", () => {
    const error = errorOf(
      readWith("media.yaml", (data) => {
        const media = data as { images: Record<string, unknown>[] };
        media.images = media.images.map((m) =>
          m["key"] === "site/avatar" ? { ...m, tags: { subject: ["unicorn"] } } : m,
        );
        return media;
      }),
    );
    expect(error.message).toMatch(/site\/avatar: unknown subject tag "unicorn"/);
  });

  test("every real image has alt text and a license", () => {
    for (const m of [...content.media.images, ...content.media.films].filter((i) => !i.placeholder))
      expect([m.key, Boolean(m.alt && m.license)]).toEqual([m.key, true]);
  });

  test("every paper and slide deck the site hosts is in public/papers, and every file there is linked", () => {
    // Papers link their PDFs, and a talk may host its slides the same way.
    const hosted = [
      ...content.research.flatMap((p) => p.links.map((l) => l.url)),
      ...content.talks.flatMap((t) => (t.slides ? [t.slides] : [])),
    ].filter((u) => HOSTED_PAPER.test(u));
    expect(hosted.length).toBeGreaterThan(0);
    for (const u of hosted) expect(existsSync(join("public", u))).toBe(true);
    expect(
      readdirSync("public/papers")
        .map((f) => `papers/${f}`)
        .toSorted(),
    ).toEqual(hosted.toSorted());
  });

  test("public/ holds only files that need a fixed address", () => {
    const FIXED =
      /^(?:favicon\.(?:ico|svg)|apple-touch-icon\.png|site\.webmanifest|icons\/[\w-]+\.(?:png|svg)|og\/[\w-]+\.png|papers\/[\w-]+\.pdf)$/;
    const files = (readdirSync("public", { recursive: true, withFileTypes: true }) as Dirent[])
      .filter((f) => f.isFile())
      .map((f) => relative("public", join(f.parentPath, f.name)));
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((f) => !FIXED.test(f))).toEqual([]);
  });

  test("an album with nothing uploaded shows one coming-soon placeholder and no film", () => {
    const pending = new Set(
      [...content.media.images, ...content.media.films]
        .filter((m) => m.placeholder)
        .map((m) => m.key),
    );
    expect(
      content.studio.flatMap((s) => s.photos.filter((k) => k !== COMING_SOON && pending.has(k))),
    ).toEqual([]);
    expect(content.studio.filter((s) => s.film && pending.has(s.film.key))).toEqual([]);
    expect(
      content.studio.filter((s) => s.photos.includes(COMING_SOON) && s.photos.length !== 1),
    ).toEqual([]);
    expect(content.studio.find((s) => s.slug === "brazil-2025")?.photos).toEqual([COMING_SOON]);
  });

  test("a Lab project needs a build, a design or code", () => {
    const root = copyOf();
    const file = join(root, "projects/pet-shelf.md");
    writeFileSync(file, readFileSync(file, "utf8").replace(/^build: .*\n/m, ""));
    expect(() => readContent(root)).toThrow(/pet-shelf\.md[\s\S]*needs a build, a design or code/);
  });
});

describe("field rules", { tags: ["sanity"] }, () => {
  const schemas = schemasFor(readLabels());
  const post = (date: unknown) => schemas.posts.safeParse({ ...buildPost(), date });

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
    [1989, false],
    [1990, true],
    [2100, true],
    [2101, false],
    [2020.5, false],
  ])("a year of %d passes: %s", (year, ok) => {
    expect(schemas.software.safeParse({ ...buildRepo(), year }).success).toBe(ok);
  });

  test.each([
    ["a bad key", { key: "Studio/A B" }, "key"],
    ["a bad version", { version: "XYZ" }, "version"],
    ["a bad sha256", { source: { name: "a.jpg", sha256: "abc" } }, "source.sha256"],
    ["an unknown tag group", { tags: { mood: ["red"] } }, "tags"],
    ["a bad capture time", { taken: "2024-12-28 09:25" }, "taken"],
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
  ])("a media entry with %s fails at %s", (_name, fields, path) => {
    const result = mediaSchema.safeParse({ images: [buildImage(fields as never)], films: [] });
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
    const images = [buildImage({ preview: `data:image/webp;base64,${b64}` })];
    expect(mediaSchema.safeParse({ images, films: [] }).success).toBe(ok);
  });

  test("a placeholder needs no preview", () => {
    const images = [buildImage({ placeholder: true, preview: undefined })];
    expect(mediaSchema.safeParse({ images, films: [] }).success).toBe(true);
  });

  test.each([
    [0, false],
    [-1, false],
    [1.5, false],
    [3, true],
  ])("an album's retired number %d passes: %s", (n, ok) => {
    const studio = schemas.studio.safeParse({ ...readStudio(), retired: [n] });
    expect(studio.success).toBe(ok);
  });

  test.each([
    [0, false],
    [1.5, false],
    [2, true],
  ])("a project's retired number %d, as media:studio --prune writes it, passes: %s", (n, ok) => {
    const project = schemas.projects.safeParse({ ...readProject(), retired: [n] });
    expect(project.success).toBe(ok);
  });
});

/** A committed project's facts, as its file's front matter holds them. */
const readProject = (): Record<string, unknown> =>
  parse(
    /^---\n([\s\S]*?)\n---/.exec(
      readFileSync("src/content/projects/entryway-bench.md", "utf8"),
    )?.[1] ?? "",
  ) as Record<string, unknown>;

/** The first committed album, as its file holds it. */
const readStudio = (): Record<string, unknown> =>
  parse(readFileSync("src/content/studio/antarctica.yaml", "utf8")) as Record<string, unknown>;
