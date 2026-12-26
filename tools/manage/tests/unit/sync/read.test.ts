// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A folder's print files and color: a TIFF beside its export goes with it as its print file, a
// TIFF alone stays, and an export in a wide profile is marked so its site copies turn to P3.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, test, vi } from "vitest";
import { Gazetteer } from "../../../src/meta/places.ts";
import { ExifTool } from "../../../src/shared/exiftool.ts";
import { headerReaders, readFolder } from "../../../src/sync/read.ts";
import { ADOBE_RGB, other, profiled, scratch } from "../../helpers/media.ts";

describe("reading a folder", { tags: ["sanity"], timeout: 30_000 }, () => {
  test("Stop is heard between pictures and between downloads, and the bar never runs back", async () => {
    const d = scratch();
    const files = [await profiled(d, "a.jpg", "srgb"), await profiled(d, "b.jpg", "srgb")];
    const extras = [other(d, "a.zip"), other(d, "b.zip")];
    const tool = new ExifTool();
    try {
      const readers = { tool, places: new Gazetteer(tool) };
      const stop = new AbortController();
      const asked: string[] = [];
      const stopAfter =
        <T>(answer: T) =>
        (file: string): Promise<T> => {
          asked.push(file);
          stop.abort(new Error("stopped"));
          return Promise.resolve(answer);
        };
      await expect(
        readFolder({ ...readers, hdr: stopAfter(false) }, files, { signal: stop.signal }),
      ).rejects.toThrow("stopped");
      expect(asked).toEqual([files[0]]);
      const again = new AbortController();
      const hashed: string[] = [];
      await expect(
        readFolder(
          {
            ...readers,
            hash: (file) => {
              hashed.push(file);
              again.abort(new Error("stopped"));
              return Promise.resolve("0".repeat(64));
            },
          },
          extras,
          { signal: again.signal },
        ),
      ).rejects.toThrow("stopped");
      expect(hashed).toEqual([extras[0]]);
      // Facts fill the first half and fingerprints the second, whatever each one's own count.
      const seen: [number, number][] = [];
      await readFolder(readers, [...files, ...extras], {
        progress: (done, total) => seen.push([done, total]),
      });
      expect(seen.every(([, total]) => total === 100)).toBe(true);
      expect(seen.map(([done]) => done)).toEqual(
        seen.map(([done]) => done).toSorted((a, b) => a - b),
      );
      expect(seen.at(-1)).toEqual([100, 100]);
    } finally {
      await tool.close();
    }
  });
});

describe("print files and color in a folder", { tags: ["sanity"], timeout: 30_000 }, () => {
  test("a TIFF goes with its export, a TIFF alone stays, a wide export is marked", async () => {
    const d = scratch();
    const a = await profiled(d, "a.jpg", ADOBE_RGB);
    const print = await profiled(d, "a.tif", ADOBE_RGB);
    const lone = await profiled(d, "b.tif", ADOBE_RGB);
    const c = await profiled(d, "c.jpg", "srgb");
    const tool = new ExifTool();
    try {
      const got = await readFolder({ tool, places: new Gazetteer(tool) }, [a, print, lone, c]);
      expect(got.uploads.map((u) => [u.file, u.wide, u.print])).toEqual([
        [a, true, print],
        [c, undefined, undefined],
      ]);
      expect(got.kept).toEqual([
        `${lone}: a print file needs a JPEG export for the site, so it stays`,
      ]);
    } finally {
      await tool.close();
    }
  });

  test("a picture sharp can't read, such as a HEIC here, isn't wide", async () => {
    const d = scratch();
    writeFileSync(join(d, "a.heic"), "not here");
    const { hdr, wide } = headerReaders();
    expect(await wide(join(d, "a.heic"))).toBe(false);
    const adobe = await profiled(d, "a.jpg", ADOBE_RGB);
    // Both answers come from one read of the picture's header.
    const read = vi.spyOn(sharp.prototype, "metadata");
    expect(await hdr(adobe)).toBe(false);
    expect(await wide(adobe)).toBe(true);
    expect(read).toHaveBeenCalledTimes(1);
    read.mockRestore();
  });
});
