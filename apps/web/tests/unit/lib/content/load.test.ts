// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Putting the collections together: each cross-check fails and names its record (content map row
// 13), albums with nothing uploaded (row 14), and posts merged by date (row 16).
// @vitest-environment node
import { describe, expect, test } from "vitest";
import { readCollections } from "../../../../src/lib/content/files";
import {
  assemble,
  collectionPath,
  COMING_SOON,
  ContentError,
  hostedSlug,
  mergePosts,
  type Collections,
  type Entry,
} from "../../../../src/lib/content/load";
import type { ExternalPost, HostedPost, Post } from "../../../../src/lib/content/schema";
import {
  buildFilm,
  buildImage,
  buildWork,
  buildProjectRecord,
  buildHostedEntry,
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

describe("collectionPath", { tags: ["sanity"] }, () => {
  test.each([
    ["software", "src/content/software/"],
    ["media", "src/content/media.yaml"],
  ] as const)("%s is at %s", (name, path) => {
    expect(collectionPath(name)).toBe(path);
  });
});

describe("assemble's checks", { tags: ["sanity"] }, () => {
  const media = REAL.media;
  test.each<[string, Partial<Collections>, string, RegExp]>([
    [
      "a media key used twice",
      {
        media: {
          ...media,
          images: [
            ...media.images,
            media.images.find((i) => i.key === "site/avatar") as (typeof media.images)[number],
          ],
        },
      },
      "src/content/media.yaml",
      /^"site\/avatar" is used twice$/,
    ],
    [
      "a tag not in its group's list",
      {
        media: {
          ...media,
          images: [...media.images, buildImage({ key: "x/1", tags: { subject: ["unicorn"] } })],
        },
      },
      "src/content/media.yaml",
      /^x\/1: unknown subject tag "unicorn"; add it to src\/content\/labels\.yaml$/,
    ],
    [
      "a role's highlight that doesn't exist",
      {
        roles: REAL.roles.map((r, i) =>
          i === 0 ? { ...r, data: { ...r.data, built: [{ kind: "talk", id: "nowhere" }] } } : r,
        ),
      },
      "src/content/roles/",
      /: no talk "nowhere"$/,
    ],
    [
      "a project's missing image",
      {
        projects: REAL.projects.map((w, i) =>
          i === 0 ? { ...w, data: { ...w.data, img: "no/such" } } : w,
        ),
      },
      "src/content/projects/",
      /: no image "no\/such" in media\.yaml$/,
    ],
    [
      "a project's gear that Toolkit doesn't list",
      {
        projects: REAL.projects.map((w, i) =>
          i === 0 ? { ...w, data: { ...w.data, gear: ["EOS R8", "A spoon"] } } : w,
        ),
      },
      "src/content/projects/",
      /: gear: "A spoon" isn't in Toolkit; use its name there \(src\/content\/toolkit\.yaml\)$/,
    ],
    [
      "a work's missing photo",
      {
        studio: [
          ...REAL.studio,
          entry(buildWork({ slug: "w", photos: ["no/photo"], order: 9001 })),
        ],
      },
      "src/content/studio/",
      /^w: no image "no\/photo" in media\.yaml$/,
    ],
    [
      "a work's missing film",
      {
        studio: [
          ...REAL.studio,
          entry(
            buildWork({
              slug: "w",
              photos: [],
              film: { key: "no/film", dur: "1:00" },
              order: 9001,
            }),
          ),
        ],
      },
      "src/content/studio/",
      /^w: no film "no\/film" in media\.yaml$/,
    ],
    [
      "an album that lists another album's photo",
      {
        studio: [
          ...REAL.studio,
          entry(buildWork({ slug: "w", photos: ["studio/antarctica/01"], order: 9001 })),
        ],
      },
      "src/content/studio/",
      /^w: "studio\/antarctica\/01" belongs to another album$/,
    ],
    [
      "an album that lists a photo with no uploaded file",
      {
        studio: [
          ...REAL.studio,
          entry(buildWork({ slug: "w", photos: ["site/coming-soon"], order: 9001 })),
        ],
      },
      "src/content/studio/",
      /^w: "site\/coming-soon" has no uploaded file yet; leave it out until it does$/,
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
      "src/content/studio/",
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
      "src/content/projects/",
      /^p: "short" is not a YouTube video id$/,
    ],
    [
      "a post's missing image",
      { posts: [...REAL.posts, post("2026-01-pic", { img: "no/pic" })] },
      "src/content/posts/",
      /^2026-01-pic: no image "no\/pic" in media\.yaml$/,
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
  ])("%s fails and names it", (_name, overrides, file, issue) => {
    const found = issuesOf(collections(overrides));
    expect(found.file).toBe(file);
    expect(found.issues).toEqual([expect.stringMatching(issue)]);
  });

  test("a file named apart from its id, and two records with one order, fail", () => {
    const [first, second] = REAL.software;
    expect(
      issuesOf(
        collections({ software: [{ ...first, id: "other" } as (typeof REAL.software)[number]] }),
      ).issues,
    ).toEqual([`other.yaml: its id is "${first?.data.id}"; name the file after it`]);
    const twin = {
      ...second,
      data: { ...second?.data, order: first?.data.order },
    } as (typeof REAL.software)[number];
    expect(
      issuesOf(collections({ software: [first as (typeof REAL.software)[number], twin] })).issues,
    ).toEqual([`${twin.id} and ${first?.id} both have order ${first?.data.order}`]);
  });

  test("a YouTube thumbnail needs no media entry", () => {
    const c = assemble(
      collections({
        studio: [
          ...REAL.studio,
          entry(buildWork({ slug: "w", photos: ["yt-aaaaaaaaaaa"], order: 9001 })),
        ],
      }),
    );
    expect(c.studio.find((s) => s.slug === "w")?.photos).toEqual(["yt-aaaaaaaaaaa"]);
  });
});

describe("albums with nothing uploaded", { tags: ["sanity"] }, () => {
  const media = {
    ...REAL.media,
    images: [...REAL.media.images, buildImage({ key: "r/1" })],
    films: [
      ...REAL.media.films,
      buildFilm({ key: "p/film", placeholder: true }),
      buildFilm({ key: "r/film" }),
    ],
  };
  const work = (slug: string, more: Parameters<typeof buildWork>[0]) => {
    const c = assemble(
      collections({
        media,
        studio: [...REAL.studio, entry(buildWork({ slug, order: 9001, ...more }))],
      }),
    );
    return c.studio.find((s) => s.slug === slug);
  };

  test.each([
    [
      "no photo and a planned film shows one coming-soon photo and no film",
      { photos: [], film: { key: "p/film", dur: "1:00" } },
      [COMING_SOON],
      undefined,
    ],
    [
      "a real film and no photo needs no coming-soon photo",
      { photos: [], film: { key: "r/film", dur: "1:00" } },
      [],
      { key: "r/film", dur: "1:00" },
    ],
    [
      "a YouTube album with no photo shows its video's thumbnail",
      { photos: [], yt: "aaaaaaaaaaa" },
      ["yt-aaaaaaaaaaa"],
      undefined,
    ],
    ["real photos stay", { photos: ["r/1"] }, ["r/1"], undefined],
  ])("%s", (_name, more, photos, film) => {
    const w = work("w", more as Parameters<typeof buildWork>[0]);
    expect(w?.photos).toEqual(photos);
    expect(w?.film).toEqual(film);
  });
});

describe("the repo's albums", { tags: ["regression"] }, () => {
  test("list only uploaded photos, so media.yaml keeps no planned album photo", () => {
    const pending = new Set(REAL.media.images.filter((m) => m.placeholder).map((m) => m.key));
    expect([...pending].filter((k) => k.startsWith("studio/"))).toEqual([]);
    expect(REAL.studio.flatMap((s) => s.data.photos.filter((k) => pending.has(k)))).toEqual([]);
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
