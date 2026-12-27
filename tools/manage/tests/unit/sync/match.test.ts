// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Matching a folder's pictures with an item's record: every outcome.
import { describe, expect, test } from "vitest";
import { recordSchema, type RecordFile } from "@markurtz/media-contract/records";
import {
  changes,
  copiesOf,
  diffItem,
  matchItem,
  uploads,
  type Candidate,
} from "../../../src/sync/match.ts";

const PATH = "studio/albums/antarctica";
const print = (c: string): string => c.repeat(64);

/** A record file, as the record keeps it. */
const file = (n: number, name: string, fp: string, extra: Partial<RecordFile> = {}): RecordFile =>
  ({
    n,
    kind: "image",
    name,
    fingerprint: print(fp),
    version: "0000aaaa",
    width: 960,
    height: 640,
    widths: [480, 960],
    preview: "data:image/webp;base64,UklGRg==",
    alt: "A penguin",
    license: "CC BY-NC 4.0",
    ...extra,
  }) as RecordFile;

const pic = (name: string, fp: string, extra: Partial<Candidate> = {}): Candidate => ({
  file: `/x/${name}`,
  name,
  fingerprint: print(fp),
  passes: true,
  ...extra,
});

const record = recordSchema.parse({
  kind: "album",
  next: 8,
  files: [
    file(1, "same.jpg", "1"),
    file(2, "details.jpg", "2"),
    file(3, "old-name.jpg", "3"),
    file(4, "edited.jpg", "4"),
    file(5, "lost-copy.jpg", "5"),
    file(6, "gone.jpg", "6"),
    file(7, "dropped.jpg", "7"),
  ],
});

/** Every copy hosted but file 5's 960. */
const hosted = new Set(
  record.files.flatMap((f) => copiesOf(PATH, f)).filter((k) => !k.startsWith(`${PATH}/05/960`)),
);

describe("diffItem", { tags: ["sanity"] }, () => {
  test("gives each picture its outcome and new ones the next numbers, by time", () => {
    const diff = diffItem(
      PATH,
      record,
      [
        pic("same.jpg", "1"),
        pic("details.jpg", "2"),
        pic("new-name.jpg", "3"),
        pic("edited.jpg", "e"),
        pic("lost-copy.jpg", "5"),
        pic("dropped.jpg", "7", { passes: false }),
        pic("late.jpg", "b", { taken: "2025-01-02 10:00:00" }),
        pic("early.jpg", "a", { taken: "2025-01-01 10:00:00" }),
        pic("untimed.jpg", "c"),
        pic("also-untimed.jpg", "f"),
        pic("left-out.jpg", "d", { passes: false }),
      ],
      {
        version: () => "0000aaaa",
        entry: (c, before) => (c.name === "details.jpg" ? { ...before, alt: "Changed" } : before),
        hosted: (k) => hosted.has(k),
      },
    );
    expect(diff.steps.map((s) => [s.n, s.outcome, s.candidate?.name ?? s.before?.name])).toEqual([
      [1, "same", "same.jpg"],
      [2, "details changed", "details.jpg"],
      [3, "renamed", "new-name.jpg"],
      [4, "re-edited", "edited.jpg"],
      [5, "repaired", "lost-copy.jpg"],
      [6, "missing", "gone.jpg"],
      [8, "new", "early.jpg"],
      [9, "new", "late.jpg"],
      [10, "new", "also-untimed.jpg"],
      [11, "new", "untimed.jpg"],
    ]);
    expect(diff.notPassing.map((f) => f.n)).toEqual([7]);
    expect(diff.leftOut).toBe(2);
  });

  test("forced, every file with the same pixels is repaired; new and re-edited stay", () => {
    const one = recordSchema.parse({
      kind: "album",
      next: 3,
      files: [file(1, "a.jpg", "1"), file(2, "b.jpg", "2")],
    });
    const diff = diffItem(PATH, one, [pic("a.jpg", "1"), pic("c.jpg", "2"), pic("d.jpg", "9")], {
      version: () => "0000aaaa",
      entry: (_c, before) => before,
      hosted: () => true,
      force: true,
    });
    expect(diff.steps.map((s) => [s.n, s.outcome])).toEqual([
      [1, "repaired"],
      [2, "repaired"],
      [3, "new"],
    ]);
  });

  test("a few files added by hand leave the record's others alone: none is missing", () => {
    const one = recordSchema.parse({
      kind: "talk",
      next: 3,
      files: [file(1, "a.jpg", "1"), file(2, "b.jpg", "2")],
    });
    const on = {
      version: () => "0000aaaa",
      entry: (_c: unknown, before: RecordFile) => before,
      hosted: () => true,
    };
    expect(diffItem(PATH, one, [pic("c.jpg", "3")], on).steps.map((s) => s.outcome)).toEqual([
      "missing",
      "missing",
      "new",
    ]);
    expect(
      diffItem(PATH, one, [pic("c.jpg", "3")], { ...on, added: true }).steps.map((s) => [
        s.n,
        s.outcome,
      ]),
    ).toEqual([[3, "new"]]);
  });

  test("copies made a new way are made again, and one record file matches one picture", () => {
    const one = recordSchema.parse({ kind: "album", next: 2, files: [file(1, "a.jpg", "1")] });
    const diff = diffItem(PATH, one, [pic("a.jpg", "1"), pic("b.jpg", "1")], {
      version: () => "1111bbbb",
      entry: (_c, before) => before,
      hosted: () => true,
    });
    expect(diff.steps.map((s) => [s.n, s.outcome])).toEqual([
      [1, "repaired"],
      [2, "new"],
    ]);
  });

  test("a name is matched without its case, and pixels before names", () => {
    const one = recordSchema.parse({
      kind: "album",
      next: 3,
      files: [file(1, "A.JPG", "1"), file(2, "b.jpg", "2")],
    });
    const diff = diffItem(PATH, one, [pic("b.jpg", "9"), pic("a.jpg", "2")], {
      version: () => "0000aaaa",
      entry: (_c, before) => before,
      hosted: () => true,
    });
    expect(diff.steps.map((s) => [s.n, s.outcome, s.candidate?.name])).toEqual([
      [1, "missing", undefined],
      [2, "renamed", "a.jpg"],
      [3, "new", "b.jpg"],
    ]);
  });
});

describe("outcomes and matching", { tags: ["sanity"] }, () => {
  test("which outcomes upload, and which change the record", () => {
    expect(["new", "re-edited", "repaired"].every((o) => uploads(o as never))).toBe(true);
    expect(uploads("renamed")).toBe(false);
    expect(changes("renamed")).toBe(true);
    expect(changes("details changed")).toBe(true);
    expect(changes("same")).toBe(false);
    expect(changes("missing")).toBe(false);
  });

  test("a folder goes to the record sharing most of its pictures", () => {
    const records = [
      {
        path: "studio/albums/b",
        record: recordSchema.parse({ kind: "album", next: 2, files: [file(1, "x.jpg", "1")] }),
      },
      {
        path: "studio/albums/a",
        record: recordSchema.parse({ kind: "album", next: 2, files: [file(1, "y.jpg", "2")] }),
      },
      {
        path: "studio/albums/c",
        record: recordSchema.parse({
          kind: "album",
          next: 3,
          files: [file(1, "p.jpg", "1"), file(2, "q.jpg", "2")],
        }),
      },
      { path: "studio/albums/d", record: recordSchema.parse({ kind: "album" }) },
    ];
    expect(matchItem(records, [pic("p.jpg", "1"), pic("y.jpg", "2")])).toBe("studio/albums/c");
    expect(matchItem(records.slice(0, 2), [pic("x.jpg", "8"), pic("y.jpg", "9")])).toBe(
      "studio/albums/a",
    );
    expect(matchItem(records, [pic("z.jpg", "9")])).toBeUndefined();
  });

  test("records compare whatever their keys' order", () => {
    const kept = file(1, "a.jpg", "1", { place: { town: "Ushuaia", code: "AR" } });
    const outcomeOf = (entry: RecordFile) =>
      diffItem(PATH, { ...record, files: [kept] }, [pic("a.jpg", "1")], {
        version: () => kept.version,
        entry: () => entry,
        hosted: () => true,
      }).steps[0]?.outcome;
    const turned = Object.fromEntries(Object.entries(kept).toReversed()) as typeof kept;
    expect(outcomeOf({ ...turned, place: { code: "AR", town: "Ushuaia" } })).toBe("same");
    expect(outcomeOf({ ...turned, place: { code: "AR", town: "Lapataia" } })).toBe(
      "details changed",
    );
    expect(copiesOf(PATH, { ...file(1, "a.jpg", "1"), widths: undefined } as never)).toEqual([]);
  });

  test("an HDR picture's copies are its WebP and its HDR JPEG at each width", () => {
    expect(copiesOf(PATH, file(1, "a.jpg", "1", { hdr: true }))).toEqual([
      `${PATH}/01/480-0000aaaa.webp`,
      `${PATH}/01/960-0000aaaa.webp`,
      `${PATH}/01/480-0000aaaa-hdr.jpg`,
      `${PATH}/01/960-0000aaaa-hdr.jpg`,
    ]);
  });
});
