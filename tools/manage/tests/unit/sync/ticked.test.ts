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
  tickedDir,
  tickedStamp,
  tickedTest,
  writeTicked,
} from "../../../src/sync/ticked.ts";
import { imageEntry, putRecord, siteCopy } from "../../helpers/site.ts";

const ANT = "studio/albums/antarctica";
const A = "a".repeat(64);
const B = "b".repeat(64);

let site = "";

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MEDIA_SITE", site);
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

  test("a list that can't be read starts again from the page; odd entries are dropped", () => {
    putRecord(site, ANT, { kind: "album", next: 2, files: [imageEntry(1)] });
    mkdirSync(tickedDir(), { recursive: true });
    expect(tickedStamp(ANT)).toBe("");
    writeFileSync(fileOf(ANT), "{ not json");
    expect(tickedStamp(ANT)).toBe("old");
    expect(readTicked(ANT).ticked).toEqual([{ fingerprint: A, name: "IMG_0001.jpg" }]);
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
    writeFileSync(fileOf(ANT), JSON.stringify({ stamp: "s", ticked: "none", from: "new" }));
    expect(tickedStamp(ANT)).toBe("s");
    // A file that parses but holds no list is no list either: started again, as the others.
    const again = [{ fingerprint: A, name: "IMG_0001.jpg" }];
    expect(readTicked(ANT)).toMatchObject({ ticked: again, from: "moved" });
    expect(tickedStamp(ANT)).not.toBe("s");
    for (const not of ["null", "{}", "[]", '"list"']) {
      writeFileSync(fileOf(ANT), not);
      expect(readTicked(ANT).ticked).toEqual(again);
    }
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
    // Re-edited before it had a file here, it is still the same name.
    expect(isTicked(list, { name: "c.jpg", fingerprint: A, file: "/f/c.jpg" })).toBe(true);
    expect(isTicked(list, {})).toBe(false);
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
