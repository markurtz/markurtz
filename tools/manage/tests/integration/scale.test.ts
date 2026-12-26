// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A big album, timed: 2,000 small pictures opened as the app opens an album, then synced. The
// limits are generous, for a loaded runner; they catch work that grows with the square of the
// album (a record rewritten after every file) or is redone on every open (pixels read again).
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CachedExifTool, Caches } from "../../src/app/cache.ts";
import { readLocal } from "../../src/app/albums/local.ts";
import { albumMedia } from "../../src/app/albums/media.ts";
import { readableRecords, readRecord } from "../../src/catalog/records.ts";
import { Gazetteer } from "../../src/meta/places.ts";
import { pool } from "../../src/shared/pool.ts";
import { fileHash } from "../../src/sync/make/file.ts";
import { probe } from "../../src/sync/make/video.ts";
import { headerReaders } from "../../src/sync/read.ts";
import { planSync, sendSync } from "../../src/sync/send.ts";
import { scratch } from "../helpers/media.ts";
import { siteCopy } from "../helpers/site.ts";
import { tickAll } from "../helpers/sync.ts";

const ANT = "studio/albums/antarctica";
const COUNT = 2000;

/** Pictures each of their own color, one second apart, tagged as a good export from Ushuaia. */
const pictures = async (dir: string, n: number): Promise<void> => {
  mkdirSync(dir, { recursive: true });
  // A few at a time: one by one is slow, and all at once opens thousands of files.
  await pool(
    Array.from({ length: n }, (_, i) => i),
    12,
    async (i) => {
      const color = `#${(((i * 2_654_435_761) >>> 8) & 0xff_ff_ff).toString(16).padStart(6, "0")}`;
      await sharp({ create: { width: 48, height: 32, channels: 3, background: color } })
        .jpeg()
        .toFile(join(dir, `IMG_${String(i).padStart(4, "0")}.jpg`));
    },
  );
  execFileSync("exiftool", [
    "-overwrite_original",
    "-q",
    "-ExifIFD:DateTimeOriginal=2024:12:28 10:00:00",
    "-ExifIFD:OffsetTimeOriginal=-03:00",
    "-XMP-photoshop:City=Ushuaia",
    "-XMP-photoshop:Country=Argentina",
    "-XMP-iptcCore:CountryCode=AR",
    "-XMP-iptcCore:AltTextAccessibility=A penguin",
    "-XMP-xmp:Rating=4",
    dir,
  ]);
  execFileSync("exiftool", [
    "-overwrite_original",
    "-q",
    "-fileorder",
    "FileName",
    "-ExifIFD:DateTimeOriginal+<0:0:${filesequence}",
    dir,
  ]);
};

beforeEach(() => {
  vi.stubEnv("MANAGE_DRIVER", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("a big album", { tags: ["regression", "on_nightly"], timeout: 20 * 60_000 }, () => {
  test("opens quickly once read, and syncs at an even pace", async () => {
    const site = siteCopy();
    vi.stubEnv("MANAGE_SITE", site);
    const folder = join(scratch(), "2024-12 Antarctica");
    await pictures(folder, COUNT);
    const localFile = join(site, "local", "settings.yaml");
    mkdirSync(join(site, "local"));
    writeFileSync(localFile, `albums:\n  ${ANT}:\n    - path: ${JSON.stringify(folder)}\n`);
    vi.stubEnv("MANAGE_LOCAL", localFile);
    tickAll(ANT, folder);
    // The readers as the app makes them, answering from the folder's cache.
    const caches = new Caches();
    const header = headerReaders();
    const tool = new CachedExifTool(caches, "exiftool", 2);
    const scanner = {
      tool,
      places: new Gazetteer(tool),
      probe: (f: string) => caches.answer(f, "ffprobe", () => probe(f)),
      hash: (f: string) => caches.answer(f, "sha256", () => fileHash(f)),
      hdr: (f: string) => caches.answer(f, "hdr", () => header.hdr(f)),
      wide: (f: string) => caches.answer(f, "wide", () => header.wide(f)),
      gallery: async () => undefined,
    };
    const open = async (): Promise<number> => {
      const at = performance.now();
      const media = await albumMedia(scanner, readLocal(localFile), ANT, {
        records: readableRecords().records,
        gallery: scanner.gallery,
        url: (key) => key,
      });
      expect(media.pictures).toHaveLength(COUNT);
      return performance.now() - at;
    };
    try {
      await open();
      // Read once, an album opens from the caches: no picture's pixels are read again.
      expect(await open()).toBeLessThan(10_000);

      const plan = await planSync([folder], { to: ANT, allowGaps: true }, {}, scanner);
      const times: number[] = [];
      const start = performance.now();
      await sendSync(plan, {
        progress: (done) => {
          if (done) times[done] = performance.now();
        },
      });
      const took = performance.now() - start;
      expect(readRecord(ANT)?.files).toHaveLength(COUNT);
      expect(took).toBeLessThan(10 * 60_000);
      // The last quarter goes about as fast as the first: a record rewritten after every file
      // made it many times slower.
      const quarter = COUNT / 4;
      const first = (times[quarter] as number) - start;
      const last = (times[COUNT] as number) - (times[COUNT - quarter] as number);
      expect(last).toBeLessThan(first * 4 + 10_000);
      // Opening the album with its record of thousands is quick too.
      expect(await open()).toBeLessThan(10_000);
    } finally {
      await tool.close();
      caches.close();
    }
  });
});
