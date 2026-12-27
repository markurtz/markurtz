// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Items' media records: page paths, addresses, the schema both sides check, and page order.
import { describe, expect, test } from "vitest";
import type { z } from "zod";
import { PREVIEW_MAX_BYTES } from "../../src/files";
import {
  coverFile,
  fileKey,
  itemPath,
  parseItemPath,
  hasCovers,
  folderOfRecord,
  pathOfFolder,
  recordFile,
  recordSchema,
  shownFiles,
  tagLeaf,
  type MediaRecord,
} from "../../src/records";

const picture = (n: number, extra: Record<string, unknown> = {}) => ({
  n,
  kind: "image" as const,
  name: `IMG_${n}.jpg`,
  fingerprint: "a".repeat(64),
  version: "0123abcd",
  width: 1600,
  height: 1067,
  widths: [480, 1600],
  preview: "data:image/webp;base64,UklGRg==",
  alt: "A penguin",
  license: "CC BY-NC 4.0",
  ...extra,
});

const film = (n: number, extra: Record<string, unknown> = {}) => ({
  n,
  kind: "video" as const,
  name: `f${n}.mp4`,
  fingerprint: "c".repeat(64),
  version: "0123abce",
  width: 1920,
  height: 1080,
  copies: [1080, 2160],
  duration: "2:14",
  preview: "data:image/webp;base64,UklGRg==",
  alt: "Penguins walking",
  license: "CC BY-NC 4.0",
  ...extra,
});

/** The messages a record's problems give, by path. */
const problems = (r: unknown): string[] => {
  const checked = recordSchema.safeParse(r);
  return checked.success
    ? []
    : checked.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
};

/** What's wrong with a film of this length. */
const lengths = (duration: string): string[] =>
  problems({ kind: "album", next: 2, files: [film(1, { duration })] });

/** The numbers of files taken at these times, in the order their page shows them. */
const takenOrder = (...taken: (string | undefined)[]): number[] =>
  shownFiles({
    files: taken.map((at, i) =>
      at ? { n: i + 1, name: `f${i + 1}`, taken: at } : { n: i + 1, name: `f${i + 1}` },
    ),
  } as unknown as MediaRecord).map((f) => f.n);

describe("tags", { tags: ["smoke"] }, () => {
  test("a tag's name is the last level of its path", () => {
    expect(tagLeaf("Animals|Birds| Penguin ")).toBe("Penguin");
    expect(tagLeaf("Penguin")).toBe("Penguin");
  });
});

describe("page paths and addresses", { tags: ["smoke"] }, () => {
  test("a page path names a kind and a short name", () => {
    expect(parseItemPath("studio/albums/antarctica")).toEqual({
      kind: "album",
      slug: "antarctica",
    });
    expect(parseItemPath("/lab/projects/coffee-table/")).toEqual({
      kind: "project",
      slug: "coffee-table",
    });
    expect(parseItemPath("studio/antarctica")).toBeUndefined();
    expect(parseItemPath("antarctica")).toBeUndefined();
    expect(parseItemPath("studio/albums/Antarctica")).toBeUndefined();
    expect(itemPath("talk", "x")).toBe("professional/speaking/x");
    expect(recordFile("lab/recipes/chili")).toBe("src/content/lab/recipes/chili/media.yaml");
    expect(
      ["studio/albums/a", "lab/recipes/b", "professional/speaking/c", "nowhere"].map(hasCovers),
    ).toEqual([true, true, false, false]);
    expect(pathOfFolder("blog/posts/2023-03-a-post")).toBe("blog/posts/a-post");
    expect(pathOfFolder("studio/albums/2023-03-trip")).toBe("studio/albums/2023-03-trip");
    // Home's pictures: its folder is the content folder itself, its path `home`.
    expect(parseItemPath("home")).toEqual({ kind: "home", slug: "home" });
    expect(parseItemPath("/home/")).toEqual({ kind: "home", slug: "home" });
    expect(itemPath("home", "anything")).toBe("home");
    expect(pathOfFolder("")).toBe("home");
    expect(recordFile("")).toBe("src/content/media.yaml");
    expect(hasCovers("home")).toBe(true);
    expect(["media.yaml", "lab/a/media.yaml", "lab/a/page.yaml"].map(folderOfRecord)).toEqual([
      "",
      "lab/a",
      undefined,
    ]);
    expect([fileKey("studio/albums/a", 1), fileKey("studio/albums/a", 112)]).toEqual([
      "studio/albums/a/01",
      "studio/albums/a/112",
    ]);
  });
});

/** What is wrong with a picture's preview. */
const previewProblems = (preview: string): string[] =>
  problems({ kind: "album", next: 2, files: [picture(1, { preview })] });

describe("the record's schema", { tags: ["sanity"] }, () => {
  test("files are ordered by the instant each was taken: its own offset, else UTC", () => {
    // 10:00 at -03:00 is 13:00 UTC, after noon UTC, however the offset is written.
    expect(takenOrder("2024-12-24T10:00:00-03:00", "2024-12-24T12:00:00Z")).toEqual([2, 1]);
    expect(takenOrder("2024-12-24T10:00:00-0300", "2024-12-24T12:00:00Z")).toEqual([2, 1]);
    // A time with no offset is read as UTC.
    expect(
      takenOrder("2024-12-24T10:00:00", "2024-12-24T09:30:00Z", "2024-12-24T10:30:00+00:00"),
    ).toEqual([2, 1, 3]);
    // A file with no time sorts last; text that is no time is no instant, so the order by it
    // never compares with NaN: such files keep their numbers' order, before the timed ones.
    expect(takenOrder(undefined, "2024-12-24T10:00:00")).toEqual([2, 1]);
    expect(takenOrder("2024-12-24T10:00:00", "soon", "2024-13-40T10:00:00")).toEqual([2, 3, 1]);
  });

  test.each([
    "2024-12-28T09:25:01",
    "2024-12-28T09:25:01Z",
    "2024-12-28T23:59:59-03:00",
    "2024-02-29T00:00:00+14:00",
  ])("%s is a capture time", (taken) => {
    expect(problems({ kind: "album", next: 2, files: [picture(1, { taken })] })).toEqual([]);
  });

  test.each([
    ["2024-12-28T24:00:00", "an hour past 23"],
    ["2024-12-28T09:60:00", "a minute past 59"],
    ["2024-12-28T09:25:61", "a second past 59"],
    ["2024-13-01T09:25:01", "a month past 12"],
    ["2024-12-32T09:25:01", "a day past 31"],
    ["2024-12-28T09:25:01+24:00", "an offset past 23 hours"],
    ["2024-12-28T09:25:01-0300", "an offset with no colon"],
  ])("%s is no capture time: %s", (taken) => {
    expect(problems({ kind: "album", next: 2, files: [picture(1, { taken })] })).toEqual([
      "files.0.taken: local time with its offset, such as 2024-12-28T09:25:01-03:00",
    ]);
  });

  test("a capture time names a day the calendar has", () => {
    expect(
      problems({ kind: "album", next: 2, files: [picture(1, { taken: "2023-02-30T09:25:01" })] }),
    ).toEqual(["files.0.taken: a day the calendar has, such as 2024-02-29"]);
  });

  test("a film's length is minutes and seconds below 60", () => {
    expect(lengths("0:07")).toEqual([]);
    expect(lengths("125:59")).toEqual([]);
    expect(lengths("1:60")).toEqual(["files.0.duration: a length as m:ss"]);
    expect(lengths("1:5")).toEqual(["files.0.duration: a length as m:ss"]);
  });

  test("a run names when it ran and what it did, and nothing else", () => {
    const run = { at: "2026-01-02T03:04:05Z", command: "catalog add" };
    const runs = (extra: Record<string, unknown>) =>
      problems({ kind: "album", next: 1, files: [], runs: [{ ...run, ...extra }] });
    expect(runs({ counts: { new: 2 }, files: { "1": "new" }, notes: ["one line"] })).toEqual([]);
    expect(runs({ at: "yesterday" })).toEqual(["runs.0.at: Invalid ISO datetime"]);
    expect(runs({ counts: { new: 0 } })).toEqual([
      "runs.0.counts.new: Too small: expected number to be >0",
    ]);
    expect(runs({ files: { one: "new" } })[0]).toMatch(/^runs\.0\.files\.one: /);
    expect(runs({ files: { "1": "lost" } })[0]).toMatch(/^runs\.0\.files\.1: /);
    expect(runs({ who: "me" })).toEqual(['runs.0: Unrecognized key: "who"']);
  });

  test("a preview is a small WebP data URI, as the site checks it too", () => {
    expect(previewProblems("data:image/webp;base64,UklGRg==")).toEqual([]);
    expect(previewProblems("data:image/png;base64,iVBORw==")).toHaveLength(1);
    const big = `data:image/webp;base64,${"A".repeat(Math.ceil((PREVIEW_MAX_BYTES * 4) / 3) + 4)}`;
    expect(previewProblems(big)).toEqual(["files.0.preview: at most 600 bytes"]);
  });

  test("fills defaults, and passes drafts with less", () => {
    expect(recordSchema.parse({ kind: "album" })).toEqual({
      kind: "album",
      order: "time",
      next: 1,
      files: [],
      runs: [],
    });
    const draft = {
      n: 1,
      kind: "image",
      name: "a.jpg",
      fingerprint: "b".repeat(64),
      version: "0123abcd",
      draft: true,
    };
    expect(problems({ kind: "album", next: 2, files: [draft] })).toEqual([]);
    expect(
      problems({
        kind: "album",
        next: 3,
        order: "list",
        list: [2, 1],
        files: [
          picture(1, {
            taken: "2024-12-28T09:25:01-03:00",
            place: { town: "Ushuaia", code: "AR", pin: [-54.8, -68.3] },
            exposure: { focal: 24, aperture: 4, shutter: "1/500", iso: 100 },
            tags: { what: ["penguin"] },
          }),
          film(2),
        ],
        runs: [
          {
            at: "2026-12-15T10:00:00Z",
            command: "media sync",
            counts: { new: 2 },
            files: { "1": "new" },
          },
        ],
      }),
    ).toEqual([]);
  });

  test("names what's wrong", () => {
    expect(
      problems({
        kind: "paper",
        next: 2,
        order: "list",
        files: [
          picture(1, { alt: undefined }),
          picture(1, { preview: `data:image/webp;base64,${"A".repeat(900)}` }),
          picture(3, { taken: "2024-12-28 09:25" }),
        ],
      }),
    ).toEqual([
      "files.1.preview: at most 600 bytes",
      "files.2.taken: local time with its offset, such as 2024-12-28T09:25:01-03:00",
      "files.0.kind: a paper takes no image files",
      "files.0.alt: every picture that is not a draft needs its alt",
      "files.1.n: 1 is used twice",
      "files.1.kind: a paper takes no image files",
      "files.2.n: 3 is not below next (2)",
      "files.2.kind: a paper takes no image files",
      "list: order: list needs a list",
    ]);
    // An experiment takes pictures and films, as its page shows them.
    expect(problems({ kind: "experiment", next: 2, files: [picture(1)] })).toEqual([]);
    expect(problems({ kind: "album", next: 2, files: [picture(1)], list: [4] })).toEqual([
      "list: no file 4",
    ]);
    const doc = { n: 2, name: "plans.pdf", fingerprint: "d".repeat(64), version: "0123abcf" };
    expect(
      problems({
        kind: "project",
        next: 4,
        files: [film(1, { copies: [720] }), { ...doc, n: 3, kind: "file", bytes: 12, type: "3mf" }],
      }),
    ).toEqual([
      "files.0.copies.0: Invalid option: expected one of 1080|2160",
      "files.1.type: a media type, such as model/3mf",
    ]);
    expect(
      problems({
        kind: "project",
        next: 4,
        files: [
          film(1),
          { ...doc, kind: "pdf", bytes: 12, pages: 3 },
          { ...doc, n: 3, kind: "file" },
        ],
      }),
    ).toEqual([
      "files.1.width: every PDF that is not a draft needs its width",
      "files.1.height: every PDF that is not a draft needs its height",
      "files.1.widths: every PDF that is not a draft needs its widths",
      "files.1.preview: every PDF that is not a draft needs its preview",
      "files.2.bytes: every download that is not a draft needs its bytes",
      "files.2.type: every download that is not a draft needs its type",
    ]);
  });
});

describe("page order", { tags: ["sanity"] }, () => {
  const files = [
    picture(1, { name: "c.jpg", taken: "2024-12-28T10:00:00-03:00" }),
    picture(2, { name: "a.jpg" }),
    picture(3, { name: "b.jpg", taken: "2024-12-28T12:00:00+00:00" }),
    picture(4, { name: "a.jpg", taken: "2024-12-28T12:00:00" }),
    { ...picture(5, { name: "d.jpg" }), draft: true as const },
    film(6),
  ];
  const record = (extra: Partial<z.input<typeof recordSchema>>) =>
    recordSchema.parse({ kind: "album", next: 7, files, ...extra });
  const order = (extra: Partial<z.input<typeof recordSchema>>) =>
    shownFiles(record(extra)).map((f) => f.n);

  test("by time, name or list, drafts left out", () => {
    expect(order({})).toEqual([3, 4, 1, 2, 6]);
    expect(order({ order: "name" })).toEqual([2, 4, 3, 1, 6]);
    expect(order({ order: "list", list: [6, 2] })).toEqual([6, 2, 1, 3, 4]);
  });

  test("the first cover that is a picture shown, else the first picture shown", () => {
    expect(coverFile(record({}), [2])?.n).toBe(2);
    expect(coverFile(record({}), [5, 6, 4])?.n).toBe(4);
    expect(coverFile(record({}), [5])?.n).toBe(3);
    expect(coverFile(record({}))?.n).toBe(3);
    expect(coverFile(recordSchema.parse({ kind: "album" }))).toBeUndefined();
  });
});
