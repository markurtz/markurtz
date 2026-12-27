// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Thumbnails and previews: made once from each kind of file, kept in the folder's cache.
import { existsSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CACHE_DIR, CachedExifTool, Caches } from "../../../src/app/cache.ts";
import { clearScratchThumbs, pruneThumbs, SIZES, thumbOf } from "../../../src/app/thumbs.ts";
import { hasGainMap } from "../../../src/sync/make/image.ts";
import {
  exif,
  fakePdftoppm,
  hdrPhoto,
  pdf,
  photo,
  raw,
  scratch,
  video,
} from "../../helpers/media.ts";

const SCRATCH_KEPT_MS = 30 * 24 * 60 * 60_000;

const caches = new Caches();
const tool = new CachedExifTool(caches);

beforeEach(async () => {
  vi.stubEnv("MANAGE_PDFTOPPM", await fakePdftoppm());
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await tool.close();
  caches.close();
});

const size = async (file: string): Promise<[number, number]> => {
  const m = await sharp(file).metadata();
  return [m.width, m.height];
};

describe("thumbnails", { tags: ["smoke"], timeout: 30_000 }, () => {
  test("of an HDR photo: an HDR preview, a JPEG that keeps the gain map, beside the SDR one", async () => {
    const d = scratch();
    const h = await hdrPhoto(d, "h.jpg", {}, 2600);
    const hdr = await thumbOf(tool, h, "hdr");
    expect(hdr.endsWith("-hdr.jpg")).toBe(true);
    expect((await sharp(hdr).metadata()).format).toBe("jpeg");
    expect((await size(hdr))[0]).toBe(SIZES.hdr);
    expect(await hasGainMap(hdr)).toBe(true);
    expect((await thumbOf(tool, h, "preview")).endsWith("-preview.webp")).toBe(true);
    const s = await photo(d, "s.jpg");
    await expect(thumbOf(tool, s, "hdr")).rejects.toThrow("s.jpg has no HDR to show");
  });

  test("of a picture: made once, by its own pixels", async () => {
    const d = scratch();
    const a = await photo(d, "a.jpg", {}, { width: 960, height: 640 });
    const [one, two] = await Promise.all([thumbOf(tool, a, "thumb"), thumbOf(tool, a, "thumb")]);
    expect(one).toBe(two);
    expect(one.startsWith(join(d, CACHE_DIR, "thumbs"))).toBe(true);
    expect(await size(one)).toEqual([SIZES.thumb, 320]);
    expect(await thumbOf(tool, a, "thumb")).toBe(one);
    // A preview is never larger than the picture.
    expect(await size(await thumbOf(tool, a, "preview"))).toEqual([960, 640]);
  });

  test("of a picture in a folder that can't be written: kept in the scratch folder", async () => {
    const d = scratch();
    // As a read-only card is: the cache's folder can't be made.
    writeFileSync(join(d, CACHE_DIR), "");
    const a = await photo(d, "a.jpg", {}, { width: 960, height: 640 });
    const one = await thumbOf(tool, a, "thumb");
    expect(one.startsWith(join(tmpdir(), "manage-thumbs"))).toBe(true);
    expect(await size(one)).toEqual([SIZES.thumb, 320]);
    expect(await thumbOf(tool, a, "thumb")).toBe(one);
  });

  test("of a HEIC or RAW: its embedded picture, turned as the file says", async () => {
    const d = scratch();
    const small = await photo(d, "small.jpg", {}, { width: 64, height: 32 });
    const big = await photo(d, "big.jpg", { "IFD0:Orientation#": 6 }, { width: 200, height: 100 });
    exif(["-q", "-overwrite_original", `-ThumbnailImage<=${small}`, big]);
    const heic = join(d, "phone.heic");
    renameSync(big, heic);
    expect(await size(await thumbOf(tool, heic, "thumb"))).toEqual([32, 64]);

    const bare = raw(d, "IMG_0001.CR3");
    await expect(thumbOf(tool, bare, "thumb")).rejects.toThrow("has no picture in it to show");
  });

  test("of a film and a PDF: the first frame and the first page", async () => {
    const d = scratch();
    const film = video(d, "clip.mp4", {}, { width: 64, height: 48 });
    expect(await size(await thumbOf(tool, film, "thumb"))).toEqual([64, 48]);
    const paper = pdf(d, "paper.pdf");
    expect(await size(await thumbOf(tool, paper, "thumb"))).toEqual([300, 400]);
  });

  test("of a file that is gone: none", async () => {
    await expect(thumbOf(tool, join(scratch(), "gone.jpg"), "thumb")).rejects.toThrow("is gone");
  });

  test("of files that changed or are gone are deleted", async () => {
    const d = scratch();
    expect(pruneThumbs(d, [])).toBe(0);
    const a = await photo(d, "a.jpg");
    const b = await photo(d, "b.jpg");
    await thumbOf(tool, a, "thumb");
    await thumbOf(tool, b, "thumb");
    writeFileSync(join(d, CACHE_DIR, "thumbs", "old.webp"), "");
    expect(pruneThumbs(d, [a])).toBe(2);
    expect(readdirSync(join(d, CACHE_DIR, "thumbs"))).toHaveLength(1);
    expect(existsSync(await thumbOf(tool, a, "thumb"))).toBe(true);
  });

  test("kept in the scratch folder are deleted as well, and a folder's own once long unused", async () => {
    vi.stubEnv("TMPDIR", scratch());
    expect(clearScratchThumbs()).toBe(0);
    const d = scratch();
    const a = await photo(d, "a.jpg");
    const b = await photo(d, "b.jpg");
    // The folder can't hold its cache: a file is in its place.
    writeFileSync(join(d, CACHE_DIR), "");
    const kept = await thumbOf(tool, a, "thumb");
    const gone = await thumbOf(tool, b, "thumb");
    expect(kept.startsWith(tmpdir())).toBe(true);
    expect(pruneThumbs(d, [a])).toBe(1);
    expect([existsSync(kept), existsSync(gone)]).toEqual([true, false]);
    expect(clearScratchThumbs()).toBe(0);
    expect(clearScratchThumbs(Date.now() + SCRATCH_KEPT_MS + 60_000)).toBe(1);
    expect(existsSync(kept)).toBe(false);
  });
});
