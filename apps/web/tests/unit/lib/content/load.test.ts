// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Putting the collections together: each cross-check fails and names its record, items take their
// pictures from their media records (drafts left out), albums with nothing uploaded, and posts
// merged by date.
// @vitest-environment node
import { describe, expect, test } from "vitest";
import { useTranslations } from "../../../../src/i18n/utils";
import { readCollections } from "../../../../src/lib/content/files";
import {
  assemble,
  collectionPath,
  collectionsOf,
  COMING_SOON,
  ContentError,
  hostedSlug,
  mergePosts,
  PLAIN,
  projectProse,
  type Collections,
  type Entry,
  type Sources,
} from "../../../../src/lib/content/load";
import {
  DOCUMENTS,
  RECORDS,
  type ExternalPost,
  type HostedPost,
  type Post,
} from "../../../../src/lib/content/schema";
import { tempDir } from "@markurtz/testing/fs";
import { withSamples } from "../../../helpers/astro-content";
import type { PageOf } from "../../../../src/lib/content/pages";
import {
  buildRecord,
  buildRecordFile,
  buildWork,
  buildProjectRecord,
  buildHostedEntry,
  buildPostEntry,
  albumEntry,
  filmRecord,
  projectEntry,
} from "../../../helpers/builders";

const REAL = readCollections();

/** The repo's collections with some replaced. */
const collections = (overrides: Partial<Collections> = {}): Collections => ({
  ...REAL,
  ...overrides,
});

/** An external post as a merged entry. */
let nextOrder = 9001;
const post = (id: string, more: Partial<ExternalPost> = {}): Entry<Post> => ({
  id,
  data: {
    title: id,
    date: "2026-01-01",
    section: "professional",
    sub: "software",
    source: "S",
    url: "https://x.test/",
    order: nextOrder++,
    ...more,
  } as Post,
});

/** A hosted post as a merged entry. */
const hostedPost = (id: string, slug: string): Entry<Post> => ({
  id,
  data: { ...buildHostedEntry(id).data, hosted: true, slug, order: nextOrder++ } as unknown as Post,
});

/** A record as an entry, its id from its own id or slug. */
const entry = <T extends { id?: string; slug?: string }>(data: T): Entry<T> => ({
  id: data.id ?? data.slug ?? "x",
  data,
});

/** The issues an assemble throws. */
const issuesOf = (c: Collections): { file: string; issues: readonly string[] } => {
  try {
    assemble(c);
  } catch (error) {
    if (error instanceof ContentError) return { file: error.file, issues: error.issues };
    throw error;
  }
  throw new Error("expected a ContentError");
};

/** A reader that hands over one of everything, and notes what it was asked for. */
const reader = (asked: string[]): Sources => ({
  records: (name) => {
    asked.push(name);
    return name === "posts" ? [buildPostEntry("2026-01-out", { title: "Out" })] : [];
  },
  document: (name) => {
    asked.push(name);
    return { doc: name };
  },
  albums: [albumEntry("an-album")],
  projects: [projectEntry("a-thing")],
  hosted: [buildHostedEntry("2026-02-here", { title: "Here" })],
  media: [filmRecord("an-album")],
  root: tempDir({}),
});

describe("collectionsOf", { tags: ["sanity"] }, () => {
  test("it asks the reader for each plain collection and document once, and builds the rest from pages", () => {
    const asked: string[] = [];
    const made = collectionsOf(reader(asked));
    expect(asked.toSorted()).toEqual([...PLAIN, ...DOCUMENTS].toSorted());
    expect(PLAIN).not.toContain("projects");
    expect(PLAIN).not.toContain("studio");
    expect(Object.keys(made).toSorted()).toEqual(
      [...RECORDS, ...DOCUMENTS, "media", "pages", "drafts"].toSorted(),
    );
    expect(made.projects.map((p) => p.id)).toEqual(["a-thing"]);
    expect(made.studio.map((w) => w.id)).toEqual(["an-album"]);
    // The hosted post joins the posts written elsewhere, newest first.
    expect(made.posts.map((p) => p.data.title)).toEqual(["Here", "Out"]);
    expect(made.labels).toEqual({ doc: "labels" });
    expect(made.pages?.map((p) => p.path).toSorted()).toEqual([
      "blog/posts/here",
      "lab/projects/a-thing",
      "studio/albums/an-album",
    ]);
    expect(made.drafts).toEqual([]);
  });

  test("the files' reader and the build's give the same content", async () => {
    const { content } = await import("../../../../src/lib/content");
    // The tests' build reads the sample media records too, so the files' reader is given them.
    const files = assemble(withSamples(readCollections())) as unknown as Record<string, unknown>;
    const built = content as unknown as Record<string, unknown>;
    const differs = Object.keys({ ...files, ...built }).filter(
      (k) => JSON.stringify(files[k]) !== JSON.stringify(built[k]),
    );
    expect(differs).toEqual([]);
  });
});

describe("collectionPath", { tags: ["sanity"] }, () => {
  test.each([
    ["software", "src/content/software/"],
    ["studio", "src/content/studio/albums/"],
    ["projects", "src/content/lab/projects/"],
  ] as const)("%s is at %s", (name, path) => {
    expect(collectionPath(name)).toBe(path);
  });
});

/** A page's layout, its keys as the schema leaves them. */
const page = (layout: Record<string, unknown>): PageOf["layout"] =>
  ({ sections: [], blocks: [], ...layout }) as PageOf["layout"];

describe("assemble's checks", { tags: ["sanity"] }, () => {
  const record = (id: string, data: Parameters<typeof buildRecord>[0] = {}) => ({
    media: [...REAL.media, { id, data: buildRecord(data) }],
  });
  test.each<[string, Partial<Collections>, string, RegExp]>([
    [
      "a tag not in its group's list",
      record("studio/albums/antarctica", {
        files: [buildRecordFile({ tags: { what: ["unicorn"] } })],
      }),
      "src/content/",
      /^studio\/albums\/antarctica\/media\.yaml: file 1 has an unknown what tag "unicorn"; add it to site\.yaml's labels$/,
    ],
    [
      "a person named with no model release",
      record("studio/albums/antarctica", {
        files: [buildRecordFile({ tags: { who: ["Mark Kurtz"] }, release: "limited" })],
      }),
      "src/content/",
      /^studio\/albums\/antarctica\/media\.yaml: file 1 names Mark Kurtz with no model release; set it in the file and sync it$/,
    ],
    [
      "a record at no item's page path",
      record("studio/antarctica"),
      "src/content/",
      /^studio\/antarctica\/media\.yaml: not at an item's page path, such as studio\/albums\/<name>$/,
    ],
    [
      "a record of another kind than its path's",
      record("lab/projects/coffee-table"),
      "src/content/",
      /^lab\/projects\/coffee-table\/media\.yaml: is a album record at a project's path$/,
    ],
    [
      "a client gallery's record",
      record("studio/clients/a-wedding", { kind: "gallery" }),
      "src/content/",
      /^studio\/clients\/a-wedding\/media\.yaml: client galleries' records live in the private bucket$/,
    ],
    [
      "a record for an album the site doesn't have",
      record("studio/albums/nowhere"),
      "src/content/",
      /^studio\/albums\/nowhere\/media\.yaml: no album "nowhere"$/,
    ],
    [
      "a role's highlight that doesn't exist",
      {
        roles: REAL.roles.map((r, i) =>
          i === 0 ? { ...r, data: { ...r.data, built: ["/professional/speaking/nowhere"] } } : r,
        ),
      },
      "src/content/roles/",
      /: no talk "nowhere"$/,
    ],
    [
      "a role's highlight in no folder of software, papers, talks or projects",
      {
        roles: REAL.roles.map((r, i) =>
          i === 0 ? { ...r, data: { ...r.data, built: ["/studio/albums/antarctica"] } } : r,
        ),
      },
      "src/content/roles/",
      /: facts\.built: \/studio\/albums\/antarctica is no software, paper, talk or project$/,
    ],
    [
      "a project's gear that Toolkit doesn't list",
      {
        projects: REAL.projects.map((w, i) =>
          i === 0 ? { ...w, data: { ...w.data, gear: ["EOS R8", "A spoon"] } } : w,
        ),
      },
      "src/content/lab/projects/",
      /: gear: "A spoon" isn't in Toolkit; use its name there \(src\/content\/toolkit\/page\.yaml\)$/,
    ],
    [
      "a talk whose video id is not YouTube's",
      {
        talks: REAL.talks.map((k, i) => (i === 0 ? { ...k, data: { ...k.data, yt: "short" } } : k)),
      },
      "src/content/talks/",
      /: "short" is not a YouTube video id$/,
    ],
    [
      "an album's video id that is not YouTube's",
      {
        studio: [
          ...REAL.studio,
          entry(buildWork({ slug: "w", photos: ["yt-aaaaaaaaaaa"], yt: "short", order: 9001 })),
        ],
      },
      "src/content/studio/albums/",
      /^w: "short" is not a YouTube video id$/,
    ],
    [
      "a project's video id that is not YouTube's",
      {
        projects: [
          ...REAL.projects,
          entry(
            buildProjectRecord({ slug: "p", yt: "short", build: {}, body: "Built.", order: 9001 }),
          ),
        ],
      },
      "src/content/lab/projects/",
      /^p: "short" is not a YouTube video id$/,
    ],
    [
      "a post's missing image",
      { posts: [...REAL.posts, post("2026-01-pic", { img: "no/pic" })] },
      "src/content/posts/",
      /^2026-01-pic: no image "no\/pic"$/,
    ],
    [
      "two hosted posts at one address",
      {
        posts: [
          ...REAL.posts,
          hostedPost("2025-01-launch", "launch"),
          hostedPost("2026-01-launch", "launch"),
        ],
      },
      "src/content/posts/",
      /^2025-01-launch and 2026-01-launch would both be blog\/launch\/$/,
    ],
    [
      "an external post listed twice",
      {
        posts: [
          ...REAL.posts,
          post("2026-01-one", { title: "Same Title" }),
          post("2026-02-two", { title: "same title " }),
        ],
      },
      "src/content/posts/",
      /^2026-01-one and 2026-02-two have the same title$/,
    ],
    [
      "a page cover its record doesn't have",
      { pages: [{ path: "studio/albums/antarctica", layout: page({ top: { covers: [999] } }) }] },
      "src/content/",
      /^studio\/albums\/antarctica\/page\.yaml: top\.covers: media\.yaml has no item 999$/,
    ],
    [
      "a page block next to a picture its record doesn't have",
      {
        pages: [
          {
            path: "lab/projects/coffee-table",
            layout: page({ blocks: [{ id: "b", type: "text", text: "x", at: { before: 999 } }] }),
          },
        ],
      },
      "src/content/",
      /^lab\/projects\/coffee-table\/page\.yaml: block "b": media\.yaml has no item 999$/,
    ],
    [
      "a page section ruling on a tag no picture has",
      {
        pages: [
          {
            path: "blog/posts/no-record",
            layout: page({ sections: [{ id: "s", rule: { what: ["Unicorn"] } }] }),
          },
        ],
      },
      "src/content/",
      /^blog\/posts\/no-record\/page\.yaml: section "s": no picture or film has the what tag "Unicorn"$/,
    ],
  ])("%s fails and names it", (_name, overrides, file, issue) => {
    const found = issuesOf(collections(overrides));
    expect(found.file).toBe(file);
    expect(found.issues).toEqual([expect.stringMatching(issue)]);
  });

  test("a Lab experiment's record is no problem here: the experiments check it against their own list", () => {
    expect(() =>
      assemble({ ...REAL, ...record("lab/experiments/a-test", { kind: "experiment" }) }),
    ).not.toThrow();
  });

  test("given somewhere to report, every problem is handed on with its collection, and none thrown", () => {
    const found: [string, string | undefined, readonly string[]][] = [];
    const c = assemble(
      collections({
        roles: REAL.roles.map((r, i) =>
          i === 0 ? { ...r, data: { ...r.data, built: ["/professional/speaking/nowhere"] } } : r,
        ),
        ...record("studio/albums/nowhere"),
      }),
      (error, collection) => found.push([error.file, collection, error.issues]),
    );
    expect(c.roles.length).toBe(REAL.roles.length);
    expect(found).toEqual([
      ["src/content/", undefined, [expect.stringMatching(/no album "nowhere"$/)]],
      ["src/content/roles/", "roles", [expect.stringMatching(/: no talk "nowhere"$/)]],
    ]);
    // Without one, the first problem throws again.
    expect(() => assemble(collections(record("studio/albums/nowhere")))).toThrow(ContentError);
  });

  test("a file named apart from its id fails", () => {
    const [first] = REAL.software;
    expect(
      issuesOf(
        collections({ software: [{ ...first, id: "other" } as (typeof REAL.software)[number]] }),
      ).issues,
    ).toEqual([`other.yaml: its id is "${first?.data.id}"; name the file after it`]);
  });

  test("a list is pinned first, then newest first, whatever its files hold", () => {
    const c = assemble(collections());
    const pins = c.software.map((r) => r.pin === true);
    // Every pinned entry comes before every other, and each part runs newest first.
    expect(pins.indexOf(false)).toBe(pins.filter(Boolean).length);
    for (const part of [c.software.filter((r) => r.pin), c.software.filter((r) => !r.pin)])
      expect(part.map((r) => r.date)).toEqual(
        part
          .map((r) => r.date)
          .toSorted()
          .toReversed(),
      );
  });
});

/** A town in Chile, as a record file's place. */
const place = (town: string) => ({
  town,
  country: "Chile",
  pin: [-53.2, -70.9] as [number, number],
});

/** A draft record for an item. */
const draft = (id: string, kind: "album" | "project" | "post") => ({
  id,
  data: buildRecord({ kind, draft: true }),
});

describe("items take their pictures from their media records", { tags: ["sanity"] }, () => {
  const ALBUM = "studio/albums/w";
  const work = (more: Parameters<typeof buildWork>[0], data?: Parameters<typeof buildRecord>[0]) =>
    assemble(
      collections({
        studio: [...REAL.studio, entry(buildWork({ slug: "w", order: 9001, ...more }))],
        media: data ? [...REAL.media, { id: ALBUM, data: buildRecord(data) }] : REAL.media,
      }),
    );
  const album = (...args: Parameters<typeof work>) =>
    work(...args).studio.find((s) => s.slug === "w");

  test.each([
    ["no record shows one coming-soon photo", {}, undefined, [COMING_SOON], undefined],
    [
      "a YouTube album with no photo shows its video's thumbnail",
      { yt: "aaaaaaaaaaa" },
      undefined,
      ["yt-aaaaaaaaaaa"],
      undefined,
    ],
    [
      "a film and no photo needs no coming-soon photo",
      {},
      { files: [buildRecordFile({ n: 1, kind: "video", duration: "1:05" })] },
      [],
      { key: `${ALBUM}/01`, dur: "1:05" },
    ],
    [
      "a film with no length yet shows 0:00",
      {},
      { files: [buildRecordFile({ n: 1, kind: "video" })] },
      [],
      { key: `${ALBUM}/01`, dur: "0:00" },
    ],
    [
      "photos follow the record's order, the cover first, drafts left out",
      { covers: [3] },
      {
        files: [
          buildRecordFile({ n: 1, taken: "2024-01-02T10:00:00-03:00" }),
          buildRecordFile({ n: 2, taken: "2024-01-01T10:00:00-03:00" }),
          buildRecordFile({ n: 3, taken: "2024-01-03T10:00:00-03:00" }),
          buildRecordFile({ n: 4, draft: true }),
        ],
      },
      [`${ALBUM}/03`, `${ALBUM}/02`, `${ALBUM}/01`],
      undefined,
    ],
  ])("%s", (_name, more, data, photos, film) => {
    const w = album(more, data);
    expect(w?.photos).toEqual(photos);
    expect(w?.film).toEqual(film);
  });

  test("an album's places are its photos' towns, in the order the photos reach them", () => {
    const w = album(
      {},
      {
        files: [
          buildRecordFile({ n: 1, place: place("Punta Arenas") }),
          buildRecordFile({ n: 2, place: place("Puerto Natales") }),
          buildRecordFile({ n: 3, place: place("Punta Arenas") }),
          buildRecordFile({ n: 4 }),
          buildRecordFile({ n: 5, place: { country: "Chile" } }),
        ],
      },
    );
    expect(w?.places).toEqual([
      {
        name: "Punta Arenas",
        country: "Chile",
        pin: [-53.2, -70.9],
        photos: [`${ALBUM}/01`, `${ALBUM}/03`],
      },
      { name: "Puerto Natales", country: "Chile", pin: [-53.2, -70.9], photos: [`${ALBUM}/02`] },
    ]);
    expect(album({}, { files: [buildRecordFile({ n: 1 })] })?.places).toBeUndefined();
  });

  test("a record's pictures and films join the media list, with the coming-soon drawing", () => {
    const c = work(
      {},
      {
        files: [
          buildRecordFile({ n: 1, caption: "A caption." }),
          buildRecordFile({
            n: 2,
            kind: "video",
            duration: "0:30",
            widths: undefined,
            copies: [1080],
          }),
        ],
      },
    );
    expect(c.media.images.find((m) => m.key === `${ALBUM}/01`)).toMatchObject({
      version: "0123abcd",
      caption: "A caption.",
      widths: [480, 960, 1600, 2400],
    });
    expect(c.media.films.find((m) => m.key === `${ALBUM}/02`)).toMatchObject({
      copies: [1080],
      duration: "0:30",
    });
    expect(c.media.films.find((m) => m.key === `${ALBUM}/02`)).not.toHaveProperty("widths");
    expect(c.media.images.find((m) => m.key === COMING_SOON)).toMatchObject({ placeholder: true });
    expect(c.records.get(ALBUM)?.files).toHaveLength(2);
  });

  test("Home's record holds the site's own pictures, by Home's key", () => {
    const c = assemble(
      collections({
        media: [
          ...REAL.media,
          { id: "home", data: buildRecord({ kind: "home", files: [buildRecordFile({ n: 1 })] }) },
        ],
      }),
    );
    expect(c.media.images.find((m) => m.key === "home/01")).toMatchObject({ version: "0123abcd" });
  });

  test("a draft record leaves its album or project out, and keeps the record apart", () => {
    const c = assemble(
      collections({
        media: [
          ...REAL.media.filter((e) => e.id !== "studio/albums/antarctica"),
          draft("studio/albums/antarctica", "album"),
          draft("lab/projects/coffee-table", "project"),
        ],
      }),
    );
    expect(c.studio.some((s) => s.slug === "antarctica")).toBe(false);
    expect(c.projects.some((w) => w.slug === "coffee-table")).toBe(false);
    expect([...c.drafts]).toEqual(["studio/albums/antarctica", "lab/projects/coffee-table"]);
    expect(c.records.has("studio/albums/antarctica")).toBe(false);
  });

  test("the dev site keeps a draft record's album and its record", () => {
    const c = assemble(
      collections({
        media: [
          ...REAL.media.filter((e) => e.id !== "studio/albums/antarctica"),
          draft("studio/albums/antarctica", "album"),
        ],
      }),
      undefined,
      true,
    );
    expect(c.studio.some((s) => s.slug === "antarctica")).toBe(true);
    expect([...c.drafts]).toEqual([]);
    expect(c.records.has("studio/albums/antarctica")).toBe(true);
  });

  test("a draft the collections left out at load takes its record with it", () => {
    const c = assemble(
      collections({
        studio: REAL.studio.filter((s) => s.data.slug !== "antarctica"),
        drafts: ["studio/albums/antarctica"],
      }),
    );
    expect([...c.drafts]).toContain("studio/albums/antarctica");
  });

  test("a draft page document leaves its album, project or hosted post out", () => {
    const hosted = REAL.posts.find((p) => p.data.hosted && p.data.slug);
    const drafted = new Set([
      "studio/albums/antarctica",
      "lab/projects/coffee-table",
      `blog/posts/${hosted?.data.slug}`,
    ]);
    const pages = (REAL.pages ?? []).map((p): PageOf =>
      drafted.has(p.path) ? Object.assign({}, p, { draft: true as const }) : p,
    );
    expect(pages.filter((p) => p.draft)).toHaveLength(3);
    const c = assemble(collections({ pages }));
    expect(c.studio.some((s) => s.slug === "antarctica")).toBe(false);
    expect(c.projects.some((w) => w.slug === "coffee-table")).toBe(false);
    expect(c.posts.some((p) => p.slug === hosted?.data.slug)).toBe(false);
    expect(c.posts.length).toBe(REAL.posts.length - 1);
    for (const path of drafted) expect(c.drafts.has(path)).toBe(true);
    // Its record goes nowhere a build writes: no media check, no redirect.
    expect(c.records.has("studio/albums/antarctica")).toBe(false);
    expect(c.media.images.some((m) => m.key.startsWith("studio/albums/antarctica/"))).toBe(false);
  });

  test("a draft page's layout is checked on the dev site, not in a build", () => {
    const pages = [
      {
        path: "studio/albums/antarctica",
        layout: page({ top: { covers: [999] } }),
        draft: true as const,
      },
    ];
    expect(() => assemble(collections({ pages }))).not.toThrow();
    expect(() => assemble(collections({ pages }), undefined, true)).toThrow(
      /antarctica\/page\.yaml: top\.covers: media\.yaml has no item 999/,
    );
  });

  test("a hosted post's draft media record leaves the post out too", () => {
    const hosted = REAL.posts.find((p) => p.data.hosted && p.data.slug);
    const id = `blog/posts/${hosted?.data.slug}`;
    const c = assemble(
      collections({
        // Its own files kept, so only the draft mark differs.
        media: [
          ...REAL.media.filter((e) => e.id !== id),
          {
            id,
            data: {
              ...(REAL.media.find((e) => e.id === id)?.data ?? buildRecord({ kind: "post" })),
              draft: true,
            },
          },
        ],
      }),
    );
    expect(c.posts.some((p) => p.slug === hosted?.data.slug)).toBe(false);
  });

  test("a project whose record holds only downloads or a film shows its drawing", () => {
    for (const kind of ["pdf", "video"] as const) {
      const c = assemble(
        collections({
          media: [
            ...REAL.media.filter((e) => e.id !== "lab/projects/pet-shelf"),
            {
              id: "lab/projects/pet-shelf",
              data: buildRecord({ kind: "project", files: [buildRecordFile({ n: 1, kind })] }),
            },
          ],
        }),
      );
      expect(c.projects.find((w) => w.slug === "pet-shelf")?.img).toBe("lab/projects/pet-shelf/01");
      expect(c.media.images.find((m) => m.key === "lab/projects/pet-shelf/01")).toMatchObject({
        placeholder: true,
      });
    }
  });

  test("a project's picture is its record's cover, its video's thumbnail, or its drawing", () => {
    const yt = entry(
      buildProjectRecord({ slug: "p", yt: "aaaaaaaaaaa", build: {}, body: "Built.", order: 9001 }),
    );
    const c = assemble(
      collections({
        projects: [...REAL.projects, yt],
        media: [
          ...REAL.media,
          {
            id: "lab/projects/coffee-table",
            data: buildRecord({ kind: "project", files: [buildRecordFile({ n: 4 })] }),
          },
        ],
      }),
    );
    const img = (slug: string) => c.projects.find((w) => w.slug === slug)?.img;
    expect(img("coffee-table")).toBe("lab/projects/coffee-table/04");
    expect(img("p")).toBe("yt-aaaaaaaaaaa");
    expect(img("pet-shelf")).toBe("lab/projects/pet-shelf/01");
    expect(c.media.images.find((m) => m.key === "lab/projects/pet-shelf/01")).toMatchObject({
      placeholder: true,
      width: 800,
    });
    expect(c.media.images.some((m) => m.key === "lab/projects/coffee-table/01")).toBe(false);
  });
});

/** A PDF in a record. */
const doc = (n: number, name: string, more: Record<string, unknown> = {}) =>
  buildRecordFile({
    n,
    kind: "pdf",
    name,
    version: "0123abcd",
    pages: 3,
    bytes: 1200,
    widths: [480],
    ...more,
  });

/**
 * The real collections, with coffee-table's plans as file n of a record holding files 1 and 2, and
 * file 3 kept a draft.
 */
const planned = (n: number) =>
  collections({
    projects: REAL.projects.map((e) =>
      e.id === "coffee-table" ? { ...e, data: { ...e.data, design: { plans: n } } } : e,
    ),
    media: [
      ...REAL.media,
      {
        id: "lab/projects/coffee-table",
        data: buildRecord({
          kind: "project",
          next: 4,
          files: [
            buildRecordFile({ n: 1 }),
            doc(2, "plans.pdf"),
            doc(3, "next.pdf", { draft: true }),
          ],
        }),
      },
    ],
  });

describe("PDFs and downloads come from the media records", { tags: ["sanity"] }, () => {
  test("a project lists its PDFs and files; a paper and a talk take their first PDF", () => {
    const c = assemble(
      collections({
        media: [
          ...REAL.media.filter((e) => e.data.kind !== "talk" && e.data.kind !== "paper"),
          {
            id: "lab/projects/coffee-table",
            data: buildRecord({
              kind: "project",
              next: 4,
              files: [
                buildRecordFile({ n: 1 }),
                doc(2, "Table Plans.pdf", { title: "The plans" }),
                buildRecordFile({
                  n: 3,
                  kind: "file",
                  name: "top.3mf",
                  bytes: 90,
                  type: "model/3mf",
                  widths: undefined,
                }),
              ],
            }),
          },
          {
            id: "professional/research/bluetooth-occupancy-2016",
            data: buildRecord({ kind: "paper", next: 2, files: [doc(1, "paper.pdf")] }),
          },
          {
            id: "professional/speaking/what-survives-compression",
            // Its picture, 2, as its page names it.
            data: buildRecord({
              kind: "talk",
              next: 3,
              files: [doc(1, "deck.pdf"), buildRecordFile({ n: 2 })],
            }),
          },
        ],
      }),
    );
    const views = c.projects.filter((w) => w.slug === "coffee-table");
    expect(views.length).toBeGreaterThan(0);
    for (const w of views)
      expect(w.downloads).toEqual([
        {
          href: "https://media.markurtz.com/lab/projects/coffee-table/02/0123abcd/table-plans.pdf",
          name: "Table Plans.pdf",
          title: "The plans",
          kind: "pdf",
          bytes: 1200,
          pages: 3,
        },
        {
          href: "https://media.markurtz.com/lab/projects/coffee-table/03/0123abcd/top.3mf",
          name: "top.3mf",
          title: undefined,
          kind: "file",
          bytes: 90,
          pages: undefined,
        },
      ]);
    expect(c.projects.find((w) => w.slug === "pet-shelf")?.downloads).toBeUndefined();
    expect(c.research.find((p) => p.id === "bluetooth-occupancy-2016")?.pdf).toBe(
      "https://media.markurtz.com/professional/research/bluetooth-occupancy-2016/01/0123abcd/paper.pdf",
    );
    expect(c.talks.find((k) => k.id === "what-survives-compression")?.slides).toMatch(
      /\/professional\/speaking\/what-survives-compression\/01\/0123abcd\/deck\.pdf$/,
    );
  });

  test("a project's plans by number are that file of its record; one it lacks or drafts fails", () => {
    const design = assemble(planned(2)).projects.find(
      (w) => w.slug === "coffee-table" && w.sub === "designs",
    );
    expect(design?.plans).toBe(
      "https://media.markurtz.com/lab/projects/coffee-table/02/0123abcd/plans.pdf",
    );
    expect(issuesOf(planned(7)).issues).toEqual([
      "coffee-table: design.plans: its media.yaml has no file 7",
    ]);
    const report: string[] = [];
    const shown = assemble(planned(7), (e) => report.push(...e.issues)).projects.find(
      (w) => w.slug === "coffee-table" && w.sub === "designs",
    );
    expect(shown?.plans).toBeUndefined();
    expect(report).toEqual(["coffee-table: design.plans: its media.yaml has no file 7"]);
    // A draft may not be on the media host yet.
    expect(issuesOf(planned(3)).issues).toEqual([
      "coffee-table: design.plans: file 3 of its media.yaml is a draft",
    ]);
  });

  test("a talk with no recording, event page or slides fails", () => {
    expect(
      issuesOf(
        collections({
          media: REAL.media.filter((e) => e.data.kind !== "talk"),
        }),
      ).issues,
    ).toEqual([
      // Its record gone, its picture goes too.
      "what-survives-compression: img 2: its media.yaml has no picture 2",
      expect.stringContaining("what-survives-compression: a talk needs a video (yt)"),
    ]);
  });
});

describe("a picture named by number", { tags: ["regression"] }, () => {
  test("is a talk's own shown file by its key; a draft is no picture yet; a site picture stays", () => {
    const [one, two, three] = REAL.talks.filter((e) => e.data.yt) as [
      (typeof REAL.talks)[number],
      (typeof REAL.talks)[number],
      (typeof REAL.talks)[number],
    ];
    const path = (k: typeof one) => `professional/speaking/${k.data.id}`;
    const c = assemble(
      collections({
        talks: REAL.talks.map((e) =>
          e === one
            ? Object.assign({}, e, { data: Object.assign({}, e.data, { img: 1 }) })
            : e === two
              ? Object.assign({}, e, { data: Object.assign({}, e.data, { img: 2 }) })
              : e === three
                ? Object.assign({}, e, { data: Object.assign({}, e.data, { img: "site/avatar" }) })
                : e,
        ),
        media: [
          ...REAL.media.filter((e) => e.id !== path(one) && e.id !== path(two)),
          {
            id: path(one),
            data: buildRecord({ kind: "talk", files: [buildRecordFile({ n: 1 })] }),
          },
          {
            id: path(two),
            data: buildRecord({ kind: "talk", files: [buildRecordFile({ n: 2, draft: true })] }),
          },
        ],
      }),
    );
    expect(c.talks.find((k) => k.id === one.data.id)?.img).toBe(`${path(one)}/01`);
    expect(c.talks.find((k) => k.id === two.data.id)?.img).toBeUndefined();
    expect(c.talks.find((k) => k.id === three.data.id)?.img).toBe("site/avatar");
  });

  test("a talk's number its record lacks fails, naming the talk", () => {
    const talk = REAL.talks.find((e) => e.data.yt) as (typeof REAL.talks)[number];
    expect(
      issuesOf(
        collections({
          talks: REAL.talks.map((e) =>
            e === talk ? Object.assign({}, e, { data: Object.assign({}, e.data, { img: 3 }) }) : e,
          ),
        }),
      ).issues,
    ).toEqual([`${talk.data.id}: img 3: its media.yaml has no picture 3`]);
  });

  test("a hosted post's number its record lacks fails, naming the post", () => {
    const hosted = REAL.posts.find((e) => e.data.hosted) as (typeof REAL.posts)[number];
    expect(
      issuesOf(
        collections({
          posts: REAL.posts.map((e) =>
            e === hosted
              ? Object.assign({}, e, { data: Object.assign({}, e.data, { img: 9 }) })
              : e,
          ),
        }),
      ).issues,
    ).toEqual([`${hosted.id}: img 9: its media.yaml has no picture 9`]);
  });
});

const external = (id: string, date: string): Entry<ExternalPost> => ({
  id,
  data: {
    title: id,
    date,
    section: "professional",
    sub: "software",
    source: "S",
    url: "https://x.test/",
  } as ExternalPost,
});

describe("hostedSlug and mergePosts", { tags: ["sanity"] }, () => {
  test("a hosted post's slug drops the date in front", () => {
    expect([hostedSlug("2026-02-a-post"), hostedSlug("a-post")]).toEqual(["a-post", "a-post"]);
  });

  test("posts merge newest first, by file name within a date, and number in that order", () => {
    const hosted: Entry<HostedPost> = buildHostedEntry("2026-02-here", { title: "Here" });
    const merged = mergePosts(
      [external("2026-01-a", "2026-01-01"), external("2026-02-b", "2026-02-01")],
      [hosted],
    );
    expect(merged.map((e) => [e.id, e.data.order])).toEqual([
      ["2026-02-here", 1],
      ["2026-02-b", 2],
      ["2026-01-a", 3],
    ]);
    expect(merged[0]?.data).toMatchObject({ hosted: true, slug: "here" });
    expect(merged[0]?.data).not.toHaveProperty("lang");
  });
});

/** A record named s with the body and parts given: all three by default. */
const projectRecord = (
  body: string | undefined,
  parts: object = { build: {}, design: {}, code: {} },
) => buildProjectRecord({ slug: "s", build: undefined, body, ...parts });

describe("projectProse", { tags: ["sanity"] }, () => {
  const t = useTranslations();
  const plans = `## ${t("lab.about.designs")}`;
  const code = `## ${t("lab.about.code")}`;

  test("the body before any heading is the first part's, each heading starts a later part's", () => {
    expect(
      projectProse(projectRecord(`Built.\n\n${plans}\n\nDrawn.\n\n${code} ##\n\nCoded.`)),
    ).toEqual({
      texts: { builds: "Built.", designs: "Drawn.", code: "Coded." },
      issues: [],
    });
  });

  test("the first part's words go first; a part with no words has none", () => {
    expect(projectProse(projectRecord(`${code}\n\nCoded.\r\n`)).texts).toEqual({ code: "Coded." });
    expect(projectProse(projectRecord(undefined)).texts).toEqual({});
    expect(projectProse(projectRecord("Drawn.", { design: {} })).texts).toEqual({
      designs: "Drawn.",
    });
  });

  test("a heading inside fenced code is words", () => {
    const body = `Built.\n\n\`\`\`\`md\n${plans}\n\`\`\`\nstill\n\`\`\`\`\n\n~~~\n${code}\n~~~`;
    expect(projectProse(projectRecord(body))).toEqual({ texts: { builds: body }, issues: [] });
  });

  test.each([
    ["an unknown heading", "Built.\n\n## Notes\n\nMore.", `"## Notes"`],
    ["the first part's own heading", `## ${t("lab.about.builds")}\n\nBuilt.`, "How I built it"],
    ["parts out of order", `${code}\n\nCoded.\n\n${plans}\n\nDrawn.`, `"${plans}"`],
    ["a part twice", `${plans}\n\nA.\n\n${plans}\n\nB.`, `"${plans}"`],
  ])("%s is an issue, and its words belong to no part", (_what, body, named) => {
    const { texts, issues } = projectProse(projectRecord(body));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain(named);
    expect(issues[0]).toContain(`use "${plans}" or "${code}"`);
    expect(Object.values(texts)).not.toContain("More.");
  });

  test("a heading in a project with one part asks for its words without one", () => {
    const { issues } = projectProse(projectRecord(`${plans}\n\nDrawn.`, { build: {} }));
    expect(issues).toEqual([
      `s/page.yaml: intro: "${plans}" isn't a heading for a later part of it, in order; with one part, write its words without a ## heading`,
    ]);
  });
});
