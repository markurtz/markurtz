// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Reading facts from exiftool's answer, and comparing them.
import { describe, expect, test } from "vitest";
import { factText, fromUtc, has, noFacts, readRow, same } from "../../../src/meta/facts.ts";

/** The facts of a photo whose GPS reads this point. */
const at = (lat: number, lon: number) =>
  readRow({
    SourceFile: "/p/IMG_2.jpg",
    "File:FileType": "JPEG",
    "Composite:GPSLatitude": lat,
    "Composite:GPSLongitude": lon,
  }).facts;

/** What a file says about itself, from exiftool's answer. */
const infoOf = (file: string, row: Record<string, unknown> = {}) =>
  readRow({ SourceFile: file, ...row }).info;

/** When a film says it started, from its name and its container's time. */
const utcOf = (file: string, created: string) =>
  infoOf(file, { "QuickTime:CreateDate": created }).utc;

/** The keywords read from this value of the flat list. */
const keywords = (subject: unknown) =>
  readRow({ SourceFile: "/a.jpg", "XMP-dc:Subject": subject }).facts.keywords;

describe("facts", { tags: ["sanity"] }, () => {
  test("one Lightroom keyword is one tag: its parents' paths and its flat copy are no tags of their own", () => {
    const r = readRow({
      SourceFile: "/p/IMG_3.jpg",
      "File:FileType": "JPEG",
      "XMP-lr:HierarchicalSubject": ["What", "What|Animals", "What|Animals|Penguins", "Who|Mark"],
      "XMP-dc:Subject": ["What", "Animals", "Penguins", "Mark", "Ice"],
    });
    expect(r.facts).toMatchObject({ what: ["Animals|Penguins"], who: ["Mark"], keywords: ["Ice"] });
  });

  test("GPS of 0, 0 is a camera with no fix, so no place", () => {
    expect(at(0, 0)).not.toHaveProperty("lat");
    expect(at(0, 0)).not.toHaveProperty("lon");
    expect(at(0, 9.5)).toMatchObject({ lat: 0, lon: 9.5 });
  });

  test("a photo's facts and where each came from", () => {
    const r = readRow({
      SourceFile: "/p/IMG_1.jpg",
      "File:FileType": "JPEG",
      "File:FileTypeExtension": "JPG",
      "IFD0:Make": "Canon",
      "IFD0:Model": "Canon EOS R8",
      "ExifIFD:LensModel": "RF24-105mm",
      "ExifIFD:SerialNumber": "123",
      "ExifIFD:DateTimeOriginal": "2024:12:24 10:00:00",
      "ExifIFD:SubSecTimeOriginal": "25",
      "ExifIFD:OffsetTimeOriginal": "-03:00",
      "Composite:GPSLatitude": -54.8,
      "Composite:GPSLongitude": -68.3,
      "IPTC:City": "Ushuaia",
      "XMP-photoshop:State": "Tierra del Fuego",
      "XMP-photoshop:Country": "Argentina",
      "IPTC:Country-PrimaryLocationCode": "AR",
      "IPTC:ObjectName": "Harbor",
      "IFD0:ImageDescription": "Boats at dusk",
      "XMP-iptcCore:AltTextAccessibility": "Boats",
      "XMP-lr:HierarchicalSubject": ["What|Birds|Penguin", "who|Mark", "Places|Ushuaia", "Scene"],
      "XMP-dc:Subject": ["Penguin", "Mark", "Ushuaia", "dusk", "Dusk"],
      "XMP-xmp:Rating": 4,
      "XMP-xmp:Label": "Green",
      "IFD0:Orientation": 1,
      "ExifIFD:ColorSpace": 1,
      "ICC_Profile:ProfileDescription": "sRGB",
      "XMP-dc:Title": "",
      "XMP-photoshop:Headline": "Harbor at dusk",
      "IPTC:By-line": "Mark Kurtz",
      "XMP-photoshop:Credit": "Mark Kurtz for the trip",
      "IFD0:Copyright": "© 2024 Mark Kurtz",
      "XMP-plus:ModelReleaseStatus": "http://ns.useplus.org/ldf/vocab/MR-LMR",
      "XMP-xmp:CreatorTool": "Adobe Photoshop Lightroom Classic 14.1 (Macintosh)",
    });
    expect(r.facts).toEqual({
      taken: "2024-12-24 10:00:00.25",
      zone: "-03:00",
      lat: -54.8,
      lon: -68.3,
      town: "Ushuaia",
      state: "Tierra del Fuego",
      country: "Argentina",
      countryCode: "AR",
      title: "Harbor",
      headline: "Harbor at dusk",
      caption: "Boats at dusk",
      alt: "Boats",
      creator: "Mark Kurtz",
      credit: "Mark Kurtz for the trip",
      copyright: "© 2024 Mark Kurtz",
      release: "limited",
      what: ["Birds|Penguin"],
      who: ["Mark"],
      scene: [],
      keywords: ["dusk"],
      rating: 4,
      label: "Green",
    });
    expect(r.sources).toMatchObject({
      taken: "ExifIFD:DateTimeOriginal",
      zone: "ExifIFD:OffsetTimeOriginal",
      town: "IPTC:City",
      what: "XMP-lr:HierarchicalSubject",
      keywords: "XMP-dc:Subject",
    });
    expect(r.info).toMatchObject({
      software: "Adobe Photoshop Lightroom Classic 14.1 (Macintosh)",
      kind: "image",
      type: "JPEG",
      serial: "123",
      lens: "RF24-105mm",
    });
    expect(r.info.present.has("IPTC:City")).toBe(true);
    expect(r.info.present.has("XMP-dc:Title")).toBe(false);
  });

  test("a video's own time with its zone, or only UTC", () => {
    const zoned = readRow({
      SourceFile: "/v.mov",
      "Keys:CreationDate": "2024:12:24 10:00:00-03:00",
      "Keys:ContentIdentifier": "ABC",
    });
    expect(zoned.facts).toMatchObject({ taken: "2024-12-24 10:00:00", zone: "-03:00" });
    expect(zoned.info.contentId).toBe("ABC");
    const utc = readRow({ SourceFile: "/v.mp4", "QuickTime:CreateDate": "2024:12:24 13:00:00" });
    expect(utc.facts.taken).toBeUndefined();
    expect(utc.info.utc).toBe("2024-12-24 13:00:00");
    expect(
      readRow({ SourceFile: "/v.mp4", "QuickTime:CreateDate": "0000:00:00 00:00:00" }).info.utc,
    ).toBeUndefined();
  });

  test("a video names its camera in its own keys, and a Pixel's name holds its start", () => {
    const pixel = readRow({
      SourceFile: "/v/PXL_20241222_210841882.mp4",
      "Keys:AndroidModel": "Pixel 8 Pro",
      "QuickTime:CreateDate": "2024:12:22 21:08:50",
    });
    expect(pixel.info).toMatchObject({
      make: "Google",
      model: "Pixel 8 Pro",
      utc: "2024-12-22 21:08:41",
    });
    expect(
      readRow({ SourceFile: "/v.mov", "Keys:Make": "Apple", "Keys:Model": "iPhone 15 Pro" }).info,
    ).toMatchObject({ make: "Apple", model: "iPhone 15 Pro" });
    expect(
      readRow({ SourceFile: "/GX010001.MP4", "GoPro:Model": "HERO12 Black" }).info,
    ).toMatchObject({ make: "GoPro", model: "HERO12 Black" });
    expect(
      readRow({
        SourceFile: "/v.mp4",
        "Keys:AndroidMake": "samsung",
        "Keys:AndroidModel": "SM-S918B",
      }).info,
    ).toMatchObject({ make: "samsung", model: "SM-S918B" });
    // A model its maker can't be told from keeps no maker; EXIF leads where a file has both.
    expect(readRow({ SourceFile: "/v.mp4", "UserData:Model": "X100" }).info.make).toBeUndefined();
    expect(
      readRow({ SourceFile: "/v.mp4", "IFD0:Model": "EOS R8", "Keys:Model": "Other" }).info.model,
    ).toBe("EOS R8");
    // A name's time after the container's, or far before it, is not the start: a renamed file.
    expect(utcOf("/v/PXL_20241222_210841882.mp4", "2024:12:22 21:08:00")).toBe(
      "2024-12-22 21:08:00",
    );
    expect(utcOf("/v/PXL_20241220_210841882.mp4", "2024:12:22 21:08:50")).toBe(
      "2024-12-22 21:08:50",
    );
    expect(utcOf("/v/clip.mp4", "2024:12:22 21:08:50")).toBe("2024-12-22 21:08:50");
  });

  test("an XMP time keeps its zone over a bad EXIF offset", () => {
    const r = readRow({
      SourceFile: "/a.png",
      "XMP-exif:DateTimeOriginal": "2024:12:24 10:00:00+01:00",
      "ExifIFD:OffsetTimeOriginal": "-03:00",
    });
    expect(r.facts.zone).toBe("+01:00");
    const bad = readRow({ SourceFile: "/a.jpg", "ExifIFD:OffsetTimeOriginal": "nonsense" });
    expect(bad.facts.zone).toBeUndefined();
  });

  test("a PDF's keywords and words", () => {
    const r = readRow({
      SourceFile: "/d.pdf",
      "PDF:Title": "Paper",
      "PDF:Subject": "About it",
      "PDF:Keywords": "ml, compression; sparsity",
      "PDF:Author": "Mark Kurtz",
      "XMP-lr:HierarchicalSubject": "What|ML",
    });
    expect(r.facts).toMatchObject({
      title: "Paper",
      caption: "About it",
      what: ["ML"],
      keywords: ["compression", "sparsity"],
    });
    expect(r.info.author).toBe("Mark Kurtz");
  });

  test("a list comes as one value, several or none, blanks left out", () => {
    expect(keywords(null)).toEqual([]);
    expect(keywords(" a ")).toEqual(["a"]);
    expect(keywords([1, "", "b"])).toEqual(["1", "b"]);
  });

  test("facts compared, and as words", () => {
    const f = { ...noFacts(), title: "T", what: ["a", "B"] };
    expect(has(f, "title")).toBe(true);
    expect(has(f, "who")).toBe(false);
    expect(has(f, "zone")).toBe(false);
    expect(same(["a", "B"], ["b", "A"])).toBe(true);
    expect(same(["a"], undefined)).toBe(false);
    expect(same(-54.8, -54.8000001)).toBe(true);
    expect(same(-54.8, -54.81)).toBe(false);
    expect(same("x", "x")).toBe(true);
    expect(factText(f, "what")).toBe("a; B");
    expect(factText(f, "zone")).toBe("");
    expect(factText({ ...f, rating: 3 }, "rating")).toBe("3");
    expect(fromUtc("2024-12-24 13:00:00", "-03:00")).toBe("2024-12-24 10:00:00");
    expect(fromUtc("2024-12-24 13:00:00.50", "+01:00")).toBe("2024-12-24 14:00:00.50");
  });
});

describe("a picture's shown size", { tags: ["smoke"] }, () => {
  test.each([
    ["6000 4000", { "IFD0:Orientation": 1 }, 6000, 4000],
    ["6000x4000", {}, 6000, 4000],
    ["6000 4000", { "IFD0:Orientation": 6 }, 4000, 6000],
    // A film shot upright keeps its turn in its track.
    ["1920 1080", { "Composite:Rotation": 90 }, 1080, 1920],
    ["1920 1080", { "Composite:Rotation": 270 }, 1080, 1920],
    ["1920 1080", { "Composite:Rotation": 180 }, 1920, 1080],
  ])("%s with %o is %i by %i", (size, turn, width, height) => {
    expect(infoOf("/a.jpg", { "Composite:ImageSize": size, ...turn })).toMatchObject({
      width,
      height,
    });
  });

  test("none without a size", () => {
    expect(infoOf("/a.jpg", { "IFD0:Orientation": 6 })).not.toHaveProperty("width");
    expect(infoOf("/a.jpg", { "Composite:ImageSize": "0 0" })).not.toHaveProperty("width");
  });
});

/** The mark of an ISO gain map. */
const ISO = { "APP2:UniformResourceName": "urn:iso:std:iso:ts:21496:-1" };

/** The dynamic range read of a picture of this type. */
const rangeOf = (row: Record<string, unknown>, type: string) =>
  infoOf("/a.jpg", { "File:FileType": type, ...row }).range;

describe("a picture's dynamic range", { tags: ["sanity"] }, () => {
  test("a JPEG with a gain map keeps its HDR; other HDR pictures lose it; the rest are SDR", () => {
    expect(rangeOf({ ...ISO, "MPF0:NumberOfImages": 2 }, "JPEG")).toBe("hdr");
    expect(rangeOf({ "XMP-hdrgm:Version": "1.0", "MPF0:NumberOfImages": 2 }, "JPEG")).toBe("hdr");
    // A gain map's tags without its picture, or a JPEG with none: SDR.
    expect(rangeOf(ISO, "JPEG")).toBeUndefined();
    expect(rangeOf({ "MPF0:NumberOfImages": 2 }, "JPEG")).toBeUndefined();
    expect(rangeOf({ "XMP-HDRGainMap:HDRGainMapVersion": 65_536 }, "HEIC")).toBe("lost");
    expect(rangeOf({ "QuickTime:TransferCharacteristics": 16 }, "AVIF")).toBe("lost");
    expect(rangeOf({ "QuickTime:TransferCharacteristics": 18 }, "HEIC")).toBe("lost");
    expect(rangeOf({ ...ISO }, "JXL")).toBe("lost");
    expect(rangeOf({ "QuickTime:TransferCharacteristics": 1 }, "AVIF")).toBeUndefined();
  });

  test("read with a picture's facts, and only for a picture", () => {
    const row = { ...ISO, "MPF0:NumberOfImages": 2, "File:FileType": "JPEG" };
    expect(readRow({ SourceFile: "/p/a.jpg", ...row }).info.range).toBe("hdr");
    expect(readRow({ SourceFile: "/p/a.jpg", "File:FileType": "JPEG" }).info.range).toBeUndefined();
    expect(readRow({ SourceFile: "/p/a.mov", ...row }).info.range).toBeUndefined();
  });
});

describe("a picture's bits", { tags: ["sanity"] }, () => {
  test("a TIFF's from its first channel, a JPEG's from the file, none when unsaid", () => {
    const both = { "IFD0:BitsPerSample": "16 16 16", "File:BitsPerSample": 8 };
    expect(infoOf("/p/a.tif", both).bits).toBe(16);
    expect(infoOf("/p/a.jpg", { "File:BitsPerSample": 8 }).bits).toBe(8);
    expect(infoOf("/p/a.jpg")).not.toHaveProperty("bits");
    expect(infoOf("/p/a.mov", { "File:BitsPerSample": 8 })).not.toHaveProperty("bits");
  });
});
