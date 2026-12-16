// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A picture's file in its item's record, from its facts.
import { describe, expect, test } from "vitest";
import { recordFileSchema, type RecordFile } from "@markurtz/media-contract/records";
import { noFacts, type Facts, type FileInfo } from "../../../src/meta/facts.ts";
import {
  cameraOf,
  entryFor,
  exposureOf,
  gapsOf,
  madeOf,
  placeOf,
  shutterText,
  takenOf,
  type Upload,
} from "../../../src/sync/record.ts";

const info = (extra: Partial<FileInfo> = {}): FileInfo => ({
  file: "/x/a.jpg",
  kind: "image",
  tree: [],
  present: new Set(),
  ...extra,
});

const pic = (facts: Partial<Facts> = {}, extra: Partial<Upload> = {}): Upload => ({
  kind: "image",
  file: "/x/a.jpg",
  name: "a.jpg",
  fingerprint: "f".repeat(64),
  passes: true,
  facts: { ...noFacts(), ...facts },
  info: info({ make: "Canon", model: "Canon EOS R8", lens: "RF24-105mm" }),
  exposure: { focal: 35.04, aperture: 7.98, seconds: 0.002, iso: 100 },
  ...extra,
});

const MADE = {
  version: "0123abcd",
  width: 1600,
  height: 1067,
  widths: [480, 960, 1600],
  preview: "data:image/webp;base64,UklGRg==",
};

describe("a picture's facts in the record", { tags: ["sanity"] }, () => {
  test("its time, with its zone when it has one", () => {
    expect(takenOf({ ...noFacts(), taken: "2024-12-28 09:25:01.25", zone: "-03:00" })).toBe(
      "2024-12-28T09:25:01-03:00",
    );
    expect(takenOf({ ...noFacts(), taken: "2024-12-28 09:25:01" })).toBe("2024-12-28T09:25:01");
    expect(takenOf(noFacts())).toBeUndefined();
  });

  test("its camera, its maker named once", () => {
    expect(cameraOf(info({ make: "Canon", model: "Canon EOS R8" }))).toBe("Canon EOS R8");
    expect(cameraOf(info({ make: "SONY", model: "ILCE-7M4" }))).toBe("SONY ILCE-7M4");
    expect(cameraOf(info({ model: "iPhone 15 Pro" }))).toBe("iPhone 15 Pro");
    expect(cameraOf(info({ make: "Apple" }))).toBe("Apple");
    expect(cameraOf(info())).toBeUndefined();
  });

  test("its exposure, as people write it", () => {
    expect(shutterText(0.002)).toBe("1/500");
    expect(shutterText(1 / 3)).toBe("1/3");
    expect(shutterText(0.5)).toBe("0.5s");
    expect(shutterText(2)).toBe("2s");
    expect(exposureOf({ focal: 35.04, aperture: 7.98, seconds: 30, iso: 99.6 })).toEqual({
      focal: 35,
      aperture: 8,
      shutter: "30s",
      iso: 100,
    });
    expect(exposureOf({})).toBeUndefined();
    expect(recordFileSchema.shape.exposure.parse(exposureOf({ seconds: 0.25 }))).toEqual({
      shutter: "1/4",
    });
  });

  test("its place, at town level, with the town's center when known", () => {
    const facts = {
      town: "Ushuaia",
      state: "Tierra del Fuego",
      country: "Argentina",
      countryCode: "ar",
    };
    expect(placeOf(pic(facts, { pin: [-54.8, -68.3] }))).toEqual({
      town: "Ushuaia",
      state: "Tierra del Fuego",
      country: "Argentina",
      code: "AR",
      pin: [-54.8, -68.3],
    });
    expect(placeOf(pic({ country: "Antarctica" }, { pin: [-64, -60] }))).toEqual({
      country: "Antarctica",
    });
    expect(placeOf(pic())).toBeUndefined();
  });

  test("what it lacks", () => {
    expect(gapsOf(pic())).toEqual(["time", "place", "alt text"]);
    expect(gapsOf(pic({ taken: "2024-12-28 09:25:01", country: "Chile" }))).toEqual([
      "time zone",
      "alt text",
    ]);
    expect(
      gapsOf(pic({ taken: "2024-12-28 09:25:01", zone: "-03:00", town: "Ushuaia", alt: "Ice" })),
    ).toEqual([]);
    const before = { alt: "From the record" } as RecordFile;
    expect(
      gapsOf(pic({ country: "Chile", taken: "2024-12-28 09:25:01", zone: "Z" }), before),
    ).toEqual([]);
  });
});

describe("entryFor", { tags: ["sanity"] }, () => {
  test("a new picture's file, as the site checks it", () => {
    const e = entryFor(
      pic({
        taken: "2024-12-28 09:25:01",
        zone: "-03:00",
        town: "Ushuaia",
        alt: "A penguin",
        title: "Gentoo",
        subject: ["penguin"],
        theme: ["Wildlife"],
      }),
      3,
      MADE,
      undefined,
      "keep",
    );
    expect(recordFileSchema.parse(e)).toEqual(e);
    expect(e).toMatchObject({
      n: 3,
      name: "a.jpg",
      version: "0123abcd",
      // Toolkit's name for the camera; a lens it doesn't list keeps its own.
      camera: "EOS R8",
      lens: "RF24-105mm",
      exposure: { focal: 35, aperture: 8, shutter: "1/500", iso: 100 },
      title: "Gentoo",
      alt: "A penguin",
      credit: "Mark Kurtz",
      license: "CC BY-NC 4.0",
      tags: { subject: ["penguin"], theme: ["Wildlife"] },
    });
    expect(e.draft).toBeUndefined();
  });

  test("the record's words stay where the file has none, and its tags join by the mode", () => {
    const before = {
      ...entryFor(pic({ alt: "Old alt" }), 2, MADE, undefined, "add"),
      caption: "Old caption",
      credit: "Someone",
      license: "All rights reserved",
      tags: { subject: ["ice"] },
    } as RecordFile;
    const now = pic({ caption: "New caption", subject: ["penguin"] });
    expect(entryFor(now, 2, MADE, before, "add")).toMatchObject({
      alt: "Old alt",
      caption: "New caption",
      credit: "Someone",
      license: "All rights reserved",
      tags: { subject: ["ice", "penguin"] },
    });
    expect(entryFor(now, 2, MADE, before, "keep").tags).toEqual({ subject: ["ice"] });
    expect(entryFor(now, 2, MADE, before, "replace").tags).toEqual({ subject: ["penguin"] });
    expect(madeOf(entryFor(now, 2, MADE, before, "add"))).toEqual(MADE);
    const sized = { ...before, priority: 2 } as RecordFile;
    expect(entryFor(now, 2, MADE, sized, "add")).toMatchObject({ priority: 2 });
  });

  test("a picture with no alt text, or a draft before, stays a draft", () => {
    expect(entryFor(pic(), 1, MADE, undefined, "add").draft).toBe(true);
    const before = {
      ...entryFor(pic({ alt: "x" }), 1, MADE, undefined, "add"),
      draft: true,
    } as RecordFile;
    expect(entryFor(pic({ alt: "x" }), 1, MADE, before, "add").draft).toBe(true);
  });
});
