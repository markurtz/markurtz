// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Each item's ticked list: started from its page, read, matched to files, written over the list
// as read, and given fingerprints as a sync sends.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  isTicked,
  notePrints,
  readTicked,
  printsOf,
  tickAsUndone,
  tickedStamp,
  tickedTest,
  writeTicked,
} from "../../../src/sync/ticked.ts";
import { imageEntry, putRecord, siteCopy } from "../../helpers/site.ts";
import { tickedDir } from "../../helpers/sync.ts";

const ANT = "studio/albums/antarctica";
const A = "a".repeat(64);
const B = "b".repeat(64);

let site = "";

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MANAGE_SITE", site);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** The list's file for the album. */
const fileOf = (item: string): string => join(tickedDir(), `${encodeURIComponent(item)}.json`);

describe("an item's ticked list", { tags: ["smoke"] }, () => {
  test("starts from what its page has, once; with nothing there, starts new and unwritten", () => {
    expect(readTicked(ANT)).toEqual({ version: 1, stamp: "", ticked: [], from: "new" });
    expect(existsSync(fileOf(ANT))).toBe(false);
    putRecord(site, ANT, {
      kind: "album",
      next: 3,
      files: [imageEntry(1), { ...imageEntry(2), fingerprint: B }],
    });
    const first = readTicked(`/${ANT}/`);
    expect(first).toMatchObject({
      from: "moved",
      ticked: [
        { fingerprint: A, name: "IMG_0001.jpg" },
        { fingerprint: B, name: "IMG_0002.jpg" },
      ],
    });
    expect(readTicked(ANT)).toEqual(first);
  });

  test("a list that can't be read is kept aside, said, and started again from the page", () => {
    putRecord(site, ANT, { kind: "album", next: 2, files: [imageEntry(1)] });
    mkdirSync(tickedDir(), { recursive: true });
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const again = [{ fingerprint: A, name: "IMG_0001.jpg" }];
    expect(tickedStamp(ANT)).toBe("");
    writeFileSync(fileOf(ANT), "{ not json");
    expect(tickedStamp(ANT)).toBe("old");
    const first = readTicked(ANT);
    expect(first.ticked).toEqual(again);
    // The file that couldn't be read is still there to mend, under another name.
    expect(first.aside).toMatch(/\.json\.unreadable-\d+$/);
    expect(readFileSync(first.aside as string, "utf8")).toBe("{ not json");
    expect(existsSync(fileOf(ANT))).toBe(false);
    expect(warned.mock.calls[0]?.[0]).toContain(`${ANT}'s ticked list couldn't be read`);
    expect(readTicked(ANT).aside).toBeUndefined();
    // A file that parses but holds no list is no list either.
    for (const not of ["null", "{}", "[]", '"list"', '{"stamp":"s","ticked":"none"}']) {
      writeFileSync(fileOf(ANT), not);
      expect(readTicked(ANT)).toMatchObject({ ticked: again, from: "moved" });
      expect(existsSync(fileOf(ANT))).toBe(false);
    }
    expect(warned).toHaveBeenCalledTimes(6);
    warned.mockRestore();
  });

  test("odd entries of a list are dropped, and one with no stamp reads as an old one", () => {
    mkdirSync(tickedDir(), { recursive: true });
    writeFileSync(
      fileOf(ANT),
      JSON.stringify({ ticked: [{ name: "a.jpg" }, { name: 3 }, { name: "b.jpg", file: 4 }] }),
    );
    expect(readTicked(ANT)).toEqual({
      version: 1,
      stamp: "old",
      ticked: [{ name: "a.jpg" }],
      from: "moved",
    });
    expect(tickedStamp(ANT)).toBe("old");
    writeFileSync(fileOf(ANT), JSON.stringify({ stamp: "s", ticked: [], from: "new" }));
    expect(tickedStamp(ANT)).toBe("s");
    expect(readTicked(ANT)).toMatchObject({ stamp: "s", from: "new" });
  });

  test("another folder's picture of a ticked name isn't ticked, and unticking it takes nothing", () => {
    // The page's own picture, as its first list has it: by its pixels and name, with no file.
    putRecord(site, ANT, { kind: "album", next: 2, files: [imageEntry(1)] });
    const list = readTicked(ANT);
    const own = { file: "/shoot-1/IMG_0001.jpg", fingerprint: A };
    const other = { file: "/shoot-2/IMG_0001.jpg", fingerprint: B };
    const here = printsOf([own, other, {}]);
    expect([...here]).toEqual([A, B]);
    expect(isTicked(list, own, here)).toBe(true);
    expect(isTicked(list, other, here)).toBe(false);
    const ticked = tickedTest(ANT, undefined, undefined, here);
    expect(ticked(own)).toBe(true);
    expect(ticked(other)).toBe(false);
    // A file of the name not fingerprinted yet (or a source file, which never is) is no more
    // the page's own while that one is in the folders.
    expect(ticked({ file: "/shoot-2/IMG_0001.jpg", name: "IMG_0001.jpg" })).toBe(false);
    expect(ticked({ file: "/shoot-2/IMG_0001.CR3", name: "IMG_0001.jpg" })).toBe(false);
    // With the page's own gone from the folders, a file of its name is that picture, edited.
    expect(tickedTest(ANT, undefined, undefined, printsOf([other]))(other)).toBe(true);
    // Unticking the other one leaves the page's own ticked; ticking it adds it beside.
    const off = writeTicked(ANT, { off: [{ ...other, name: "IMG_0001.jpg" }] }, list.stamp);
    expect(readTicked(ANT).ticked).toEqual([{ fingerprint: A, name: "IMG_0001.jpg" }]);
    writeTicked(
      ANT,
      { on: [{ ...other, name: "IMG_0001.jpg" }] },
      (off as { stamp: string }).stamp,
    );
    expect(readTicked(ANT).ticked).toEqual([
      { fingerprint: A, name: "IMG_0001.jpg" },
      { fingerprint: B, name: "IMG_0001.jpg", file: "/shoot-2/IMG_0001.jpg" },
    ]);
    expect(isTicked(readTicked(ANT), other, here)).toBe(true);
    // The same file, edited since it was ticked, is unticked by its file.
    writeTicked(
      ANT,
      { off: [{ fingerprint: "c".repeat(64), name: "IMG_0001.jpg", file: other.file }] },
      readTicked(ANT).stamp,
    );
    expect(readTicked(ANT).ticked).toEqual([{ fingerprint: A, name: "IMG_0001.jpg" }]);
  });

  test("names a file by its pixels, by its file here, else by its name", () => {
    const list = {
      ticked: [
        { fingerprint: A, name: "a.jpg", file: "/f/a.jpg" },
        { name: "B.JPG" },
        { fingerprint: B, name: "c.jpg" },
      ],
    };
    expect(isTicked(list, { fingerprint: A, file: "/elsewhere/z.jpg" })).toBe(true);
    // Re-edited in place: the same file here.
    expect(isTicked(list, { fingerprint: B, file: "/f/a.jpg" })).toBe(true);
    expect(isTicked(list, { file: "/g/a.jpg" })).toBe(false);
    expect(isTicked(list, { file: "/g/b.jpg" })).toBe(true);
    expect(isTicked(list, { name: "b.jpg" })).toBe(true);
    // The site's own file of another folder's picture with the same name: another picture.
    expect(isTicked(list, { name: "c.jpg", fingerprint: A.replace("a", "c") })).toBe(false);
    // Re-edited before it had a file here, it is still the same name: its pixels are new ones.
    const edited = { name: "c.jpg", fingerprint: "c".repeat(64), file: "/f/c.jpg" };
    expect(isTicked(list, edited)).toBe(true);
    expect(isTicked(list, edited, printsOf([edited]))).toBe(true);
    // While the pixels it was ticked by are still in the folders, that file is the ticked one.
    expect(isTicked(list, edited, printsOf([edited, { fingerprint: B }]))).toBe(false);
    expect(isTicked(list, {})).toBe(false);
  });

  test("a file ticked by its place isn't taken for the site's copy of another folder's file", () => {
    // /day1/IMG_0001.jpg went up and was unticked since; /day2's file of the name is ticked.
    mkdirSync(tickedDir(), { recursive: true });
    const day2 = { name: "IMG_0001.jpg", file: "/day2/IMG_0001.jpg" };
    writeFileSync(fileOf(ANT), JSON.stringify({ stamp: "s", ticked: [day2] }));
    const sent = [{ name: "IMG_0001.jpg", fingerprint: A }];
    const day1 = { file: "/day1/IMG_0001.jpg", fingerprint: A };
    const ticked = tickedTest(ANT, undefined, sent, printsOf([day1, { fingerprint: B }]));
    expect(ticked(day1)).toBe(false);
    expect(ticked({ file: day2.file, fingerprint: B })).toBe(true);
    // With no file here of the site's pixels, the ticked file is the site's picture, edited.
    expect(tickedTest(ANT, undefined, sent, printsOf([]))({ fingerprint: A })).toBe(true);
  });

  test("unticking another folder's unread file of a name leaves the page's own picture ticked", () => {
    putRecord(site, ANT, { kind: "album", next: 2, files: [imageEntry(1)] });
    const own = { fingerprint: A, name: "IMG_0001.jpg" };
    const day2 = { name: "IMG_0001.jpg", file: "/day2/IMG_0001.jpg" };
    const here = printsOf([own]);
    const off = writeTicked(ANT, { off: [day2] }, readTicked(ANT).stamp, { here });
    if (!off.kept) throw new Error("refused");
    expect(readTicked(ANT).ticked).toEqual([own]);
    // Ticked, it sits beside the page's own; unticked again, only it goes.
    const on = writeTicked(ANT, { on: [day2] }, off.stamp, { here });
    if (!on.kept) throw new Error("refused");
    expect(readTicked(ANT).ticked).toEqual([own, day2]);
    writeTicked(ANT, { off: [day2] }, on.stamp, { here });
    expect(readTicked(ANT).ticked).toEqual([own]);
    // With the page's own picture gone from the folders, the file of its name is that picture.
    writeTicked(ANT, { off: [day2] }, readTicked(ANT).stamp, { here: printsOf([]) });
    expect(readTicked(ANT).ticked).toEqual([]);
  });

  test("a look writes nothing: the first list is kept from the first tick, over what was read", () => {
    putRecord(site, ANT, { kind: "album", next: 2, files: [imageEntry(1)] });
    const first = readTicked(ANT);
    expect(first.stamp).toMatch(/^page-[0-9a-f]{16}$/);
    expect(readTicked(ANT)).toEqual(first);
    tickedTest(ANT, undefined, undefined, printsOf([]));
    notePrints(ANT, [{ name: "IMG_0001.jpg", fingerprint: A }]);
    expect(existsSync(fileOf(ANT))).toBe(false);
    expect(tickedStamp(ANT)).toBe("");
    // The page changed since the look: a write over the older look is refused.
    putRecord(site, ANT, { kind: "album", next: 3, files: [imageEntry(1), imageEntry(2)] });
    expect(writeTicked(ANT, { off: [{ name: "IMG_0001.jpg" }] }, first.stamp).kept).toBe(false);
    const wrote = writeTicked(ANT, { off: [{ name: "IMG_0001.jpg" }] }, readTicked(ANT).stamp);
    expect(wrote.kept).toBe(true);
    expect(readTicked(ANT)).toMatchObject({ ticked: [{ name: "IMG_0002.jpg" }], from: "moved" });
    // A client gallery's first list is its photos, which the caller has read.
    const first1 = [{ fingerprint: B, name: "p1.jpg" }];
    const photos = () => first1;
    const gallery = "studio/clients/wedding";
    const seeded = readTicked(gallery, photos);
    expect(seeded.ticked).toEqual(photos());
    expect(writeTicked(gallery, { on: [{ name: "p2.jpg" }] }, seeded.stamp).kept).toBe(false);
    expect(
      writeTicked(gallery, { on: [{ name: "p2.jpg" }] }, seeded.stamp, { seed: photos }).kept,
    ).toBe(true);
    expect(readTicked(gallery).ticked).toEqual([...photos(), { name: "p2.jpg" }]);
  });

  test("a file the site has under a ticked name stays ticked by its pixels, renamed", () => {
    mkdirSync(tickedDir(), { recursive: true });
    writeFileSync(fileOf(ANT), JSON.stringify({ stamp: "s", ticked: [{ name: "b.jpg" }] }));
    const ticked = tickedTest(
      ANT,
      undefined,
      [{ name: "b.jpg", fingerprint: B }, { name: "z.jpg", fingerprint: A }, { name: "y.jpg" }],
      printsOf([]),
    );
    expect(ticked({ file: "/f/renamed.jpg", fingerprint: B })).toBe(true);
    expect(ticked({ file: "/f/other.jpg", fingerprint: A })).toBe(false);
    expect(ticked({ file: "/f/plain.jpg" })).toBe(false);
  });

  test("is written over the list as read, and refused once another write came between", () => {
    const { stamp } = readTicked(ANT);
    const wrote = writeTicked(
      ANT,
      {
        on: [
          { name: "a.jpg", file: "/f/a.jpg" },
          { name: "A.jpg", file: "/f/a.jpg" },
        ],
      },
      stamp,
    );
    if (!wrote.kept) throw new Error("refused");
    expect(readTicked(ANT)).toMatchObject({
      stamp: wrote.stamp,
      ticked: [{ name: "a.jpg", file: "/f/a.jpg" }],
      from: "new",
    });
    // Ticked again from elsewhere, it is named as it is now; one written over an old read is
    // refused, with the list as it is.
    const moved = writeTicked(ANT, { on: [{ name: "a.jpg", file: "/g/a.jpg" }] }, wrote.stamp);
    if (!moved.kept) throw new Error("refused");
    expect(readTicked(ANT).ticked).toEqual([
      { name: "a.jpg", file: "/f/a.jpg" },
      { name: "a.jpg", file: "/g/a.jpg" },
    ]);
    expect(writeTicked(ANT, { off: [{ name: "a.jpg" }] }, wrote.stamp)).toMatchObject({
      kept: false,
      now: { stamp: moved.stamp },
    });
    const off = writeTicked(ANT, { off: [{ name: "a.jpg", fingerprint: A }] }, moved.stamp);
    if (!off.kept) throw new Error("refused");
    expect(readTicked(ANT).ticked).toEqual([]);
    expect(JSON.parse(readFileSync(fileOf(ANT), "utf8"))).toMatchObject({ version: 1 });
  });

  test("an undo in Changes ticks what comes back and unticks what it takes off", () => {
    putRecord(site, ANT, { kind: "album", next: 2, files: [imageEntry(1)] });
    const own = { fingerprint: A, name: "IMG_0001.jpg" };
    const added = { fingerprint: B, name: "b.jpg", file: "/f/b.jpg" };
    writeTicked(ANT, { off: [own], on: [added] }, readTicked(ANT).stamp);
    expect(readTicked(ANT).ticked).toEqual([added]);
    tickAsUndone(ANT, { on: [own], off: [{ fingerprint: B, name: "b.jpg" }] });
    expect(readTicked(ANT).ticked).toEqual([own]);
  });

  test("takes the fingerprints of what a sync sent, and ticks nothing new", () => {
    const { stamp } = readTicked(ANT);
    writeTicked(
      ANT,
      {
        on: [
          { name: "a.jpg", file: "/f/a.jpg" },
          { fingerprint: B, name: "b.jpg" },
        ],
      },
      stamp,
    );
    const before = readTicked(ANT).stamp;
    notePrints(ANT, [{ file: "/f/other.jpg", fingerprint: A }, { file: "/f/a.jpg" }]);
    expect(readTicked(ANT).stamp).toBe(before);
    notePrints(ANT, [
      { file: "/f/a.jpg", fingerprint: A },
      { file: "/f/new.jpg", fingerprint: "c".repeat(64) },
    ]);
    expect(readTicked(ANT).ticked).toEqual([
      { name: "a.jpg", file: "/f/a.jpg", fingerprint: A },
      { fingerprint: B, name: "b.jpg" },
    ]);
  });
});
