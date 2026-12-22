// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A folder's print files and color: a TIFF beside its export goes with it as its print file, a
// TIFF alone stays, and an export in a wide profile is marked so its site copies turn to P3.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { Gazetteer } from "../../../src/meta/places.ts";
import { ExifTool } from "../../../src/shared/exiftool.ts";
import { isWide, readFolder } from "../../../src/sync/read.ts";
import { ADOBE_RGB, profiled, scratch } from "../../helpers/media.ts";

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
    expect(await isWide(join(d, "a.heic"))).toBe(false);
    expect(await isWide(await profiled(d, "a.jpg", ADOBE_RGB))).toBe(true);
  });
});
