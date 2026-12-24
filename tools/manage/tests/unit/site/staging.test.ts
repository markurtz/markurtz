// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Pictures in two steps, on a copy of the site's content: while the Site manager runs, a Sync
// makes its copies in the staging folder and writes the record, sending nothing; Publish's upload
// then sends them to the host and empties the folder.
import { existsSync, mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { readRecord } from "../../../src/catalog/records.ts";
import { InputError } from "../../../src/shared/job.ts";
import { stagedIn, stageFile, uploadStaged } from "../../../src/site/stage.ts";
import { hostFromEnv } from "../../../src/storage.ts";
import { fakePdftoppm, pdf, photo, raw, scratch, tagsOf } from "../../helpers/media.ts";
import { putRecord, siteCopy } from "../../helpers/site.ts";
import { syncNow, tickAll } from "../../helpers/sync.ts";

const TALK = "professional/speaking/what-survives-compression";
const ANT = "studio/albums/antarctica";
const FACTS = {
  "ExifIFD:DateTimeOriginal": "2024:12:28 09:25:01",
  "ExifIFD:OffsetTimeOriginal": "-03:00",
  "XMP-iptcCore:AltTextAccessibility": "A lecture hall",
  "ExifIFD:SerialNumber": "123456789012",
  "GPS:GPSLatitude": 42.36,
  "GPS:GPSLatitudeRef": "N",
};

let site: string;
let staged: string;

beforeEach(() => {
  site = siteCopy(true);
  staged = mkdtempSync(join(tmpdir(), "manage-staged-"));
  vi.stubEnv("MEDIA_DRIVER", "");
  vi.stubEnv("MEDIA_SITE", site);
  vi.stubEnv("MEDIA_STAGED", staged);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("staging", { tags: ["sanity"], timeout: 60_000 }, () => {
  test("one file goes into a page's record by number, its copies staged and stripped", async () => {
    const d = scratch();
    const file = await photo(d, "hall.jpg", FACTS, { width: 1200, height: 800 });
    // The talk has its slides (1) and its picture (2) already; a talk's picture needs no place.
    expect(await stageFile(TALK, file)).toEqual({ n: 3, gaps: [] });
    const entry = readRecord(TALK)?.files.find((f) => f.n === 3);
    expect(entry).toMatchObject({ kind: "image", name: "hall.jpg", alt: "A lecture hall" });
    const keys = await stagedIn(staged);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.every((k) => k.startsWith(`${TALK}/03/`))).toBe(true);
    // Nothing went to the host.
    expect(existsSync(join(site, "public/media", TALK))).toBe(false);
    const tags = tagsOf(join(staged, keys[0] as string), "-a");
    expect(Object.keys(tags).join(" ")).not.toMatch(/GPS|Serial/);
    // Staged again, the same file is the same number.
    expect((await stageFile(TALK, file)).n).toBe(3);
  });

  test("a file a page doesn't take, or one that can't go, is refused", async () => {
    const d = scratch();
    putRecord(site, ANT, { kind: "album" });
    await expect(stageFile(ANT, pdf(d, "plans.pdf"))).rejects.toBeInstanceOf(InputError);
    await expect(stageFile(ANT, raw(d, "IMG_0009.CR3"))).rejects.toThrow(
      /IMG_0009\.CR3 can't go on studio\/albums\/antarctica: .*RAW file never goes up/,
    );
  });

  test("a Sync stages, a staged PDF too; upload sends what the records name and empties the folder", async () => {
    const d = join(scratch(), "Antarctica");
    mkdirSync(d);
    await photo(d, "IMG_0001.jpg", { ...FACTS, "XMP-photoshop:Country": "Antarctica" });
    putRecord(site, ANT, { kind: "album" });
    tickAll(ANT, d);
    await syncNow([d], { to: ANT });
    const slides = scratch();
    // Its cover is drawn by a stand-in, so the test runs where poppler isn't installed (CI).
    vi.stubEnv("MEDIA_PDFTOPPM", await fakePdftoppm());
    await stageFile(TALK, pdf(slides, "slides.pdf"));
    const keys = await stagedIn(staged);
    expect(keys.some((k) => k.startsWith(`${ANT}/01/`))).toBe(true);
    expect(keys.some((k) => k.startsWith(`${TALK}/03/`) && k.endsWith("/slides.pdf"))).toBe(true);
    expect(existsSync(join(site, "public/media"))).toBe(false);

    const host = hostFromEnv();
    const done = await uploadStaged(staged, host);
    expect(done.sent.toSorted()).toEqual(keys);
    expect(done.dropped).toEqual([]);
    expect(await stagedIn(staged)).toEqual([]);
    expect(readdirSync(join(site, "public/media", ANT, "01")).length).toBeGreaterThan(0);
  });
});
