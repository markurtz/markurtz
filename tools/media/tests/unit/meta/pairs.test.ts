// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Which files are one picture: RAW + JPEG, Live Photos, and originals with their exports.
import { describe, expect, test } from "vitest";
import { noFacts, type Read } from "../../../src/meta/facts.ts";
import { isTiff, kindOf, printOf } from "../../../src/meta/files.ts";
import { pairUp, type Unit } from "../../../src/meta/pairs.ts";

/** A read file with only what pairing looks at. */
const read = (
  file: string,
  extra: { taken?: string; serial?: string; model?: string; contentId?: string } = {},
): Read => ({
  info: {
    file,
    kind: kindOf(file),
    present: new Set(),
    tree: [],
    ...(extra.serial ? { serial: extra.serial } : {}),
    ...(extra.model ? { model: extra.model } : {}),
    ...(extra.contentId ? { contentId: extra.contentId } : {}),
  },
  facts: { ...noFacts(), ...(extra.taken ? { taken: extra.taken } : {}) },
  sources: {},
});

const files = (u: { members: readonly Read[] }): string[] => u.members.map((m) => m.info.file);

describe("pairs", { tags: ["sanity"] }, () => {
  test("in one folder: RAW + JPEG and a Live Photo, the export first", () => {
    const { units } = pairUp([
      read("/a/IMG_1.CR3"),
      read("/a/img_1.jpg"),
      read("/a/IMG_2.HEIC"),
      read("/a/IMG_2.MOV"),
      read("/a/IMG_3.jpg"),
      read("/b/IMG_3.jpg"),
    ]);
    expect(units.map(files)).toEqual([
      ["/a/img_1.jpg", "/a/IMG_1.CR3"],
      ["/a/IMG_2.HEIC", "/a/IMG_2.MOV"],
      ["/a/IMG_3.jpg"],
      ["/b/IMG_3.jpg"],
    ]);
    expect(units[0]?.why).toEqual(["RAW original of the same name"]);
    expect(units[1]?.why).toEqual(["Live Photo video of the same name"]);
  });

  test("a TIFF beside an export of the same name is its print file, after it", () => {
    const { units } = pairUp([
      read("/a/IMG_4.tif"),
      read("/a/IMG_4.CR3"),
      read("/a/IMG_4.jpg"),
      read("/a/IMG_5.TIFF"),
    ]);
    expect(units.map(files)).toEqual([
      ["/a/IMG_4.jpg", "/a/IMG_4.tif", "/a/IMG_4.CR3"],
      ["/a/IMG_5.TIFF"],
    ]);
    expect(units[0]?.why).toEqual(["print file of the same name", "RAW original of the same name"]);
    expect(printOf(files(units[0] as Unit))).toBe("/a/IMG_4.tif");
    // A TIFF alone, or leading, is no export's print file.
    expect(printOf(files(units[1] as Unit))).toBeUndefined();
    expect(printOf(["/a/x.tif", "/a/y.tif"])).toBeUndefined();
    expect(printOf([])).toBeUndefined();
    expect(["a.tif", "a.TIFF", "a.jpg", "a.tiff.jpg"].map(isTiff)).toEqual([
      true,
      true,
      false,
      false,
    ]);
    // Two TIFFs of one name: the second is another copy.
    const two = pairUp([read("/c/x.tif"), read("/c/X.TIF")]).units;
    expect(two[0]?.why).toEqual(["another copy of the same name"]);
  });

  test("a Live Photo by its content id", () => {
    const { units } = pairUp([
      read("/a/IMG_5.HEIC", { contentId: "X" }),
      read("/a/clip.MOV", { contentId: "X" }),
      read("/b/other.MOV", { contentId: "X" }),
    ]);
    expect(units.map(files)).toEqual([["/a/IMG_5.HEIC", "/a/clip.MOV"], ["/b/other.MOV"]]);
    expect(units[0]?.why).toEqual(["Live Photo video of the same content id"]);
  });

  test("originals with their exports: by name, then by time and camera", () => {
    const t = "2024-12-24 10:00:00.25";
    const { units, unsure } = pairUp([
      read("/raw/IMG_1.CR3", { taken: "2024-12-24 09:00:00.00", serial: "S" }),
      read("/out/IMG_1.jpg"),
      read("/web/IMG_1.jpg"),
      read("/raw/IMG_2.CR3", { taken: t, serial: "S" }),
      read("/out/Trip-2.jpg", { taken: "2024-12-24 10:00:00", model: "R8" }),
      read("/raw/IMG_3.CR3", { taken: "2024-12-24 11:00:00.10", serial: "S" }),
      read("/out/Trip-3.jpg", { taken: "2024-12-24 11:00:00.90", serial: "S" }),
      read("/raw/IMG_4.CR3", { taken: "2024-12-24 12:00:00.00", serial: "S" }),
      read("/out/Trip-4.jpg", { taken: "2024-12-24 12:00:00.00", serial: "T" }),
      read("/raw/IMG_5.CR3", { taken: "2024-12-24 13:00:00.00", model: "R8" }),
      read("/out/Trip-5.jpg", { taken: "2024-12-24 13:00:00.00", model: "R8" }),
      read("/raw/IMG_6.CR3", { taken: "2024-12-24 14:00:00.00", model: "R8" }),
      read("/out/Trip-6.jpg", { taken: "2024-12-24 14:00:00.00", model: "R6" }),
      read("/out/no-time.jpg"),
    ]);
    const lead = (f: string) => units.find((u) => files(u).includes(f));
    expect(files(lead("/raw/IMG_1.CR3") as never)).toEqual([
      "/out/IMG_1.jpg",
      "/web/IMG_1.jpg",
      "/raw/IMG_1.CR3",
    ]);
    expect(lead("/raw/IMG_1.CR3")?.why).toEqual([
      "another copy of the same name",
      "RAW original of the same name",
    ]);
    expect(files(lead("/raw/IMG_2.CR3") as never)).toEqual(["/out/Trip-2.jpg", "/raw/IMG_2.CR3"]);
    expect(files(lead("/raw/IMG_3.CR3") as never)).toEqual(["/raw/IMG_3.CR3"]);
    expect(files(lead("/raw/IMG_4.CR3") as never)).toEqual(["/raw/IMG_4.CR3"]);
    expect(files(lead("/raw/IMG_5.CR3") as never)).toEqual(["/out/Trip-5.jpg", "/raw/IMG_5.CR3"]);
    expect(lead("/raw/IMG_5.CR3")?.why).toEqual([
      "RAW original taken at the same time by the same camera",
    ]);
    expect(files(lead("/raw/IMG_6.CR3") as never)).toEqual(["/raw/IMG_6.CR3"]);
    expect(unsure).toEqual([]);
  });

  test("a time two originals share pairs nothing and is listed", () => {
    const t = "2024-12-24 10:00:00.25";
    const { units, unsure } = pairUp([
      read("/raw/IMG_1.CR3", { taken: t }),
      read("/raw/IMG_2.CR3", { taken: t }),
      read("/out/Trip.jpg", { taken: t }),
    ]);
    expect(units).toHaveLength(3);
    expect(unsure[0]).toMatch(/^\/out\/Trip\.jpg: taken at 2024-12-24 10:00:00 like 2 originals/);
  });
});
