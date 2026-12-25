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
      read("/raw/out/IMG_1.jpg", { taken: "2024-12-24 09:00:00", serial: "S" }),
      read("/raw/out/web/IMG_1.jpg", { taken: "2024-12-24 09:00:01", model: "R8" }),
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
      "/raw/out/IMG_1.jpg",
      "/raw/out/web/IMG_1.jpg",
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

  test("two shoots that share a file name stay two pictures", () => {
    const iceland = { taken: "2019-06-01 12:00:00", serial: "A" };
    const antarctica = { taken: "2024-12-24 10:00:00", serial: "B" };
    const { units, unsure } = pairUp([
      read("/lib/2019-iceland/IMG_0001.CR3", iceland),
      read("/lib/2024-antarctica/IMG_0001.jpg", antarctica),
      read("/lib/2022-utah/img_0001.JPG", { taken: "2022-03-01 08:00:00", serial: "C" }),
    ]);
    expect(units.map(files)).toEqual([
      ["/lib/2019-iceland/IMG_0001.CR3"],
      ["/lib/2022-utah/img_0001.JPG"],
      ["/lib/2024-antarctica/IMG_0001.jpg"],
    ]);
    // Sibling folders are never compared by name, so nothing is unsure either.
    expect(unsure).toEqual([]);
    // The same time and camera in a sibling folder is not a name match (the time step owns it).
    const beside = pairUp([
      read("/lib/a/IMG_1.CR3", iceland),
      read("/lib/ab/IMG_1.jpg", iceland),
    ]).units;
    expect(beside[0]?.why).toEqual(["RAW original taken at the same time by the same camera"]);
  });

  test("a name pairs in a nested folder only when time and camera agree", () => {
    const at: Parameters<typeof read>[1] = { taken: "2024-12-24 10:00:00.25", serial: "S" };
    const pair = (exp: Parameters<typeof read>[1], raw = at, folder = "/shoot/exports") =>
      pairUp([read("/shoot/IMG_1.CR3", raw), read(`${folder}/IMG_1.jpg`, exp)]);
    // The export nested under the RAW, however deep; never the RAW under the export.
    expect(pair(at).units.map(files)).toEqual([["/shoot/exports/IMG_1.jpg", "/shoot/IMG_1.CR3"]]);
    expect(pair(at, at, "/shoot/exports/web").units).toHaveLength(1);
    const above = pairUp([read("/shoot/raw/IMG_1.CR3"), read("/shoot/IMG_1.jpg")]);
    expect(above.units).toHaveLength(2);
    expect(above.unsure).toEqual([]);
    expect(pair(at).units[0]?.why).toEqual(["RAW original of the same name"]);
    // Within a second counts; two seconds, another serial or another model doesn't.
    expect(pair({ taken: "2024-12-24 10:00:01", serial: "S" }).units).toHaveLength(1);
    for (const other of [
      { taken: "2024-12-24 10:00:02.50", serial: "S" },
      { taken: "2024-12-24 10:00:00.25", serial: "T" },
      { taken: "2024-12-24 10:00:00.25", model: "R6" },
    ]) {
      const { units, unsure } = pair(other, { ...at, model: "R8" });
      expect(units).toHaveLength(2);
      expect(unsure).toEqual([
        "/shoot/exports/IMG_1.jpg: /shoot/IMG_1.CR3 has its name, but they don't share a capture time and camera; left as a picture of its own",
      ]);
    }
    // No capture time on either side is not agreement.
    expect(pair({}).units).toHaveLength(2);
    expect(pair(at, {}).unsure).toHaveLength(1);
    expect(pair({ taken: "not a time" }).units).toHaveLength(2);
  });

  test("an export two originals could own pairs with neither", () => {
    const at = { taken: "2024-12-24 10:00:00", serial: "S" };
    const { units, unsure } = pairUp([
      read("/shoot/IMG_1.CR3", at),
      read("/shoot/day/IMG_1.CR3", at),
      read("/shoot/day/out/IMG_1.jpg", at),
    ]);
    expect(units).toHaveLength(3);
    expect(unsure).toEqual([
      "/shoot/day/out/IMG_1.jpg: 2 originals have its name (/shoot/IMG_1.CR3, /shoot/day/IMG_1.CR3); left as a picture of its own",
    ]);
  });

  test("beside each other, a RAW from another shoot is a picture of its own", () => {
    const { units, unsure } = pairUp([
      read("/a/IMG_1.CR3", { taken: "2019-06-01 12:00:00", serial: "A" }),
      read("/a/IMG_1.jpg", { taken: "2024-12-24 10:00:00", serial: "B" }),
      read("/a/IMG_1.tif"),
    ]);
    expect(units.map(files)).toEqual([["/a/IMG_1.CR3"], ["/a/IMG_1.jpg", "/a/IMG_1.tif"]]);
    expect(unsure).toEqual([
      "/a/IMG_1.jpg: /a/IMG_1.CR3 has its name but another time or camera; left as a picture of its own",
    ]);
  });
});
