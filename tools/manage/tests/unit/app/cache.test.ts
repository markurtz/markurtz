// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The app's cache: answers kept by a file's size and time, and an exiftool that answers from it.
import { existsSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { CACHE_DIR, CachedExifTool, Caches, stampOf } from "../../../src/app/cache.ts";
import { ExifTool } from "../../../src/shared/exiftool.ts";
import { photo, scratch } from "../../helpers/media.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the cache", { tags: ["smoke"] }, () => {
  test("keeps an answer while the file is unchanged, in the file's folder", async () => {
    const d = scratch();
    const file = join(d, "a.txt");
    writeFileSync(file, "one");
    const caches = new Caches();
    const work = vi.fn<() => Promise<{ said: string }>>(async () => ({ said: "one" }));
    expect(await caches.answer(file, "ask", work)).toEqual({ said: "one" });
    expect(await caches.answer(file, "ask", work)).toEqual({ said: "one" });
    expect(work).toHaveBeenCalledTimes(1);
    expect(existsSync(join(d, CACHE_DIR, "index.sqlite"))).toBe(true);
    expect(existsSync(join(d, CACHE_DIR, "thumbs"))).toBe(true);

    utimesSync(file, new Date(), new Date(Date.now() + 5000));
    await caches.answer(file, "ask", work);
    expect(work).toHaveBeenCalledTimes(2);
    caches.close();
    // A new launch reads what the last one kept.
    const again = new Caches();
    await again.answer(file, "ask", work);
    expect(work).toHaveBeenCalledTimes(2);
    again.close();
  });

  test("keeps so many folders open, closing the one used longest ago, and forgets files gone", async () => {
    const [a, b, c] = [scratch(), scratch(), scratch()].map((d) => join(d, "f.txt"));
    for (const f of [a, b, c]) writeFileSync(f as string, "x");
    const caches = new Caches(2);
    const first = caches.of(a as string);
    caches.of(b as string);
    expect(caches.of(a as string) === first).toBe(true);
    // Used in turn a, b, c: a is the one used longest ago, so it closes, and b stays open.
    const bOpen = caches.of(b as string);
    caches.of(c as string);
    expect(caches.of(b as string) === bOpen).toBe(true);
    expect(caches.of(a as string) === first).toBe(false);
    caches.close();
    // A file taken from its folder: its answers go when the folder's cache next opens.
    const d = scratch();
    const kept = join(d, "kept.txt");
    const goes = join(d, "goes.txt");
    writeFileSync(kept, "k");
    writeFileSync(goes, "g");
    const one = new Caches();
    const stamp = stampOf(goes) as NonNullable<ReturnType<typeof stampOf>>;
    one.of(goes).put(goes, "ask", stamp, 1);
    one.of(kept).put(kept, "ask", stampOf(kept) as typeof stamp, 2);
    one.close();
    rmSync(goes);
    const two = new Caches();
    expect(two.of(goes).get(goes, "ask", stamp)).toBeUndefined();
    expect(two.of(kept).get(kept, "ask", stampOf(kept) as typeof stamp)).toBe(2);
    two.close();
  });

  test("a folder that can't hold a cache is read every time, uncached", async () => {
    const d = scratch();
    const file = join(d, "a.txt");
    writeFileSync(file, "one");
    // As a read-only card is: the cache's folder can't be made.
    writeFileSync(join(d, CACHE_DIR), "");
    const caches = new Caches();
    const work = vi.fn<() => Promise<string>>(async () => "one");
    expect(await caches.answer(file, "ask", work)).toBe("one");
    expect(await caches.answer(file, "ask", work)).toBe("one");
    expect(work).toHaveBeenCalledTimes(2);
    caches.close();
  });

  test("asks every time about a file that is gone", async () => {
    const caches = new Caches();
    const gone = join(scratch(), "gone.txt");
    const work = vi.fn<() => Promise<number>>(async () => 1);
    await caches.answer(gone, "ask", work);
    await caches.answer(gone, "ask", work);
    expect(work).toHaveBeenCalledTimes(2);
    expect(stampOf(gone)).toBeUndefined();
    expect(stampOf(scratch())).toBeUndefined();
  });
});

describe("the cached exiftool", { tags: ["smoke"] }, () => {
  test("asks exiftool only about files it hasn't seen as they are", async () => {
    const d = scratch();
    const a = await photo(d, "a.jpg", { "XMP-dc:Title": "A" });
    const b = await photo(d, "b.jpg", { "XMP-dc:Title": "B" });
    const caches = new Caches();
    const tool = new CachedExifTool(caches);
    const asked = vi.spyOn(ExifTool.prototype, "json");
    try {
      const first = await tool.json<Record<string, unknown>>(["-G1", "-XMP-dc:Title", a]);
      expect(first).toEqual([{ SourceFile: a, "XMP-dc:Title": "A" }]);
      const both = await tool.json<Record<string, unknown>>(["-G1", "-XMP-dc:Title", a, b]);
      expect(both.map((r) => r["XMP-dc:Title"]).toSorted()).toEqual(["A", "B"]);
      expect(asked).toHaveBeenLastCalledWith(["-G1", "-XMP-dc:Title", b]);
      await tool.json(["-G1", "-XMP-dc:Title", a, b]);
      expect(asked).toHaveBeenCalledTimes(2);
      // Another question is asked anew; one with no files goes straight to exiftool.
      await tool.json(["-G1", "-XMP-dc:Description", a]);
      expect(asked).toHaveBeenCalledTimes(3);
      await tool.json(["-ver"]);
      expect(asked).toHaveBeenCalledTimes(4);
    } finally {
      await tool.close();
      caches.close();
    }
  });

  test("remembers a file exiftool said nothing of", async () => {
    const d = scratch();
    const a = await photo(d, "a.jpg");
    const caches = new Caches();
    const tool = new CachedExifTool(caches);
    const asked = vi.spyOn(ExifTool.prototype, "json").mockResolvedValueOnce([]);
    try {
      expect(await tool.json(["-G1", a])).toEqual([]);
      expect(await tool.json(["-G1", a])).toEqual([]);
      expect(asked).toHaveBeenCalledTimes(1);
    } finally {
      await tool.close();
      caches.close();
    }
  });
});
