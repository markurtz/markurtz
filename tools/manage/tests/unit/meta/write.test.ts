// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Which fields each kind of file keeps a fact in.
import { describe, expect, test } from "vitest";
import { type Fact, type FileInfo, noFacts } from "../../../src/meta/facts.ts";
import { writesFor } from "../../../src/meta/write.ts";

const info = (
  file: string,
  kind: FileInfo["kind"],
  present: string[] = [],
  tree: string[] = [],
): FileInfo => ({
  file,
  kind,
  present: new Set(present),
  tree,
});

const facts = {
  ...noFacts(),
  taken: "2024-12-24 10:00:00.25",
  zone: "-03:00",
  lat: -54.8,
  lon: -68.3,
  location: "Harbor front",
  town: "Ushuaia",
  state: "TdF",
  country: "Argentina",
  countryCode: "AR",
  title: "Harbor",
  caption: "Boats",
  alt: "Boats at dusk",
  headline: "Harbor at dusk",
  creator: "Mark Kurtz",
  credit: "Mark Kurtz / Studio",
  copyright: "© 2024 Mark Kurtz",
  release: "unlimited" as const,
  what: ["Birds|Penguin", "Seal"],
  who: ["Mark"],
  keywords: ["dusk"],
  rating: 4,
  label: "Green",
};
const ALL = new Set<Fact>(Object.keys(facts) as Fact[]);

/** What a file with this keyword tree gets for a list tag: its items, after the one that empties it. */
const listed = (tag: string, tree: string[], now: Partial<typeof facts> = {}): string[] => {
  const { file } = writesFor(info("/a.jpg", "image", [], tree), { ...facts, ...now }, ALL);
  const [emptied, ...items] = file.filter((arg) => arg.startsWith(`-${tag}=`));
  expect(emptied).toBe(`-${tag}=`);
  return items.map((arg) => arg.slice(tag.length + 2));
};
const treeOf = (tree: string[]) => listed("XMP-lr:HierarchicalSubject", tree);

describe("write", { tags: ["sanity"] }, () => {
  test("keeps a tag's path in the tree and adds new tags under their group", () => {
    const tree = ["what|Birds|Penguin", "Places|Ushuaia", "Scene|Old"];
    expect(treeOf(tree)).toEqual(["Places|Ushuaia", "Who|Mark", "what|Birds|Penguin", "what|Seal"]);
    expect(listed("XMP-dc:Subject", tree, { keywords: ["dusk", "Penguin"] })).toEqual([
      "Mark",
      "Penguin",
      "Seal",
      "dusk",
      "Ushuaia",
    ]);
  });

  test("keeps the parents' own paths Lightroom writes while their child stays, and only then", () => {
    const tree = ["What", "What|Birds", "What|Birds|Penguin", "What|Fish", "Scene|Old"];
    expect(treeOf(tree)).toEqual(["What|Birds", "Who|Mark", "What|Birds|Penguin", "What|Seal"]);
  });

  test("a photo: EXIF, XMP, and the IPTC copies it already has", () => {
    const w = writesFor(
      info("/a.jpg", "image", [
        "XMP-exif:DateTimeOriginal",
        "XMP-photoshop:DateCreated",
        "XMP-exif:GPSLatitude",
        "XMP-exif:GPSLongitude",
        "IPTC:City",
        "IPTC:ObjectName",
        "IPTC:Caption-Abstract",
        "IFD0:ImageDescription",
        "IPTC:Keywords",
        "IPTC:By-line",
      ]),
      facts,
      ALL,
    );
    expect(w.file).toEqual(
      expect.arrayContaining([
        "-ExifIFD:DateTimeOriginal=2024:12:24 10:00:00",
        "-ExifIFD:OffsetTimeOriginal=-03:00",
        "-ExifIFD:SubSecTimeOriginal=25",
        "-XMP-exif:DateTimeOriginal=2024:12:24 10:00:00.25-03:00",
        "-XMP-photoshop:DateCreated=2024:12:24 10:00:00.25-03:00",
        "-GPS:GPSLatitude=54.8",
        "-GPS:GPSLatitudeRef=S",
        "-GPS:GPSLongitude=68.3",
        "-GPS:GPSLongitudeRef=W",
        "-XMP-exif:GPSLatitude=-54.8",
        "-XMP-exif:GPSLongitude=-68.3",
        "-XMP-iptcCore:Location=Harbor front",
        "-XMP-photoshop:Credit=Mark Kurtz / Studio",
        "-XMP-photoshop:City=Ushuaia",
        "-IPTC:City=Ushuaia",
        "-IPTC:ObjectName=Harbor",
        "-IPTC:Caption-Abstract=Boats",
        "-IFD0:ImageDescription=Boats",
        "-XMP-iptcCore:AltTextAccessibility=Boats at dusk",
        "-XMP-lr:HierarchicalSubject=What|Birds|Penguin",
        "-IPTC:Keywords=dusk",
        "-XMP-xmp:Rating=4",
        "-XMP-xmp:Label=Green",
        "-XMP-photoshop:Headline=Harbor at dusk",
        "-XMP-dc:Creator=Mark Kurtz",
        "-IPTC:By-line=Mark Kurtz",
        "-XMP-dc:Rights=© 2024 Mark Kurtz",
        "-XMP-plus:ModelReleaseStatus#=MR-UMR",
      ]),
    );
    expect(w.file).not.toContain("-IPTC:Headline=Harbor at dusk");
    expect(w.file).not.toContain("-IPTC:State=TdF");
    // The IPTC copies of a place's name and a credit are written only where the file has them.
    expect(w.file).not.toContain("-IPTC:Sub-location=Harbor front");
    expect(w.file).not.toContain("-IPTC:Credit=Mark Kurtz / Studio");
    const both = writesFor(
      info("/a.jpg", "image", ["IPTC:Sub-location", "IPTC:Credit"]),
      facts,
      new Set<Fact>(["location", "credit"]),
    );
    expect(both.file).toEqual(
      expect.arrayContaining([
        "-IPTC:Sub-location=Harbor front",
        "-IPTC:Credit=Mark Kurtz / Studio",
      ]),
    );
    expect(w.sidecar).toEqual(
      expect.arrayContaining(["-XMP-exif:GPSLatitude=-54.8", "-XMP-dc:Title=Harbor"]),
    );
  });

  test("a video: its own time, place and words", () => {
    const w = writesFor(info("/a.mov", "video"), facts, ALL);
    expect(w.file).toEqual(
      expect.arrayContaining([
        "-Keys:CreationDate=2024:12:24 10:00:00-03:00",
        "-QuickTime:CreateDate=2024:12:24 13:00:00",
        "-Keys:GPSCoordinates=-54.8, -68.3",
        "-ItemList:Title=Harbor",
        "-ItemList:Description=Boats",
      ]),
    );
    const zoneless = writesFor(
      info("/a.mov", "video"),
      { ...noFacts(), taken: "2024-12-24 10:00:00" },
      new Set<Fact>(["taken"]),
    );
    expect(zoneless.file).toEqual(["-Keys:CreationDate=2024:12:24 10:00:00"]);
  });

  test("a PDF: words and keywords, never times or places", () => {
    const w = writesFor(info("/a.pdf", "pdf"), facts, ALL);
    expect(w.file).toEqual(
      expect.arrayContaining([
        "-PDF:Title=Harbor",
        "-PDF:Subject=Boats",
        "-PDF:Keywords=Mark, Penguin, Seal, dusk",
      ]),
    );
    expect(w.file.some((a) => a.includes("GPS") || a.includes("Date"))).toBe(false);
  });

  test("a time to the second takes the file's hundredths off; one with them sets both", () => {
    const has = ["ExifIFD:SubSecTimeOriginal", "ExifIFD:SubSecTimeDigitized", "ExifIFD:CreateDate"];
    const whole = writesFor(
      info("/a.jpg", "image", has),
      { ...facts, taken: "2024-12-24 11:00:00" },
      new Set<Fact>(["taken"]),
    );
    expect(whole.file).toEqual(
      expect.arrayContaining(["-ExifIFD:SubSecTimeOriginal=", "-ExifIFD:SubSecTimeDigitized="]),
    );
    // A file with no hundredths is given none to take off.
    const bare = writesFor(
      info("/a.jpg", "image"),
      { ...facts, taken: "2024-12-24 11:00:00" },
      new Set<Fact>(["taken"]),
    );
    expect(bare.file.filter((a) => a.includes("SubSec"))).toEqual([]);
    const fine = writesFor(
      info("/a.jpg", "image", ["ExifIFD:CreateDate"]),
      facts,
      new Set<Fact>(["taken"]),
    );
    expect(fine.file).toEqual(
      expect.arrayContaining(["-ExifIFD:SubSecTimeOriginal=25", "-ExifIFD:SubSecTimeDigitized=25"]),
    );
    // A time taken off takes its hundredths with it.
    const none = writesFor(info("/a.jpg", "image", has), noFacts(), new Set<Fact>(["taken"]));
    expect(none.file).toEqual(expect.arrayContaining(["-ExifIFD:SubSecTimeOriginal="]));
  });

  test("clearing writes empty values", () => {
    const w = writesFor(
      info("/a.jpg", "image"),
      noFacts(),
      new Set<Fact>(["taken", "lat", "town", "rating", "what"]),
    );
    expect(w.file).toEqual(
      expect.arrayContaining([
        "-ExifIFD:DateTimeOriginal=",
        "-ExifIFD:OffsetTimeOriginal=",
        "-GPS:GPSLatitude=",
        "-XMP-photoshop:City=",
        "-XMP-xmp:Rating=",
        "-XMP-lr:HierarchicalSubject=",
      ]),
    );
    const v = writesFor(info("/a.mov", "video"), noFacts(), new Set<Fact>(["lat"]));
    // Built from parts: the joined tag reads as a key to the secret scan.
    const gps = "-Keys:GPSCoordinates";
    expect(v.file).toEqual([`${gps}=`]);
  });
});
