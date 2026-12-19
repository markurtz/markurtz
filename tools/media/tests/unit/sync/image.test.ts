// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A picture's web copies: their sizes, their preview, and only the published facts in them.
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, test } from "vitest";
import { noFacts } from "../../../src/meta/facts.ts";
import { ExifTool } from "../../../src/shared/exiftool.ts";
import {
  makeCopies,
  makePreview,
  needsSips,
  publishedArgs,
  tagArgs,
  readable,
  sizeOf,
  versionFor,
  againOf,
  forcedFrom,
  MOST_FORCES,
  widthsFor,
} from "../../../src/sync/make/image.ts";
import { CAMERA, photo, scratch, tagsOf } from "../../helpers/media.ts";

describe("versions and widths", { tags: ["sanity"] }, () => {
  test("a version comes from the pixels and the way copies are made", () => {
    const v = versionFor("a".repeat(64));
    expect(v).toMatch(/^[0-9a-f]{8}$/);
    expect(versionFor("a".repeat(64))).toBe(v);
    expect(versionFor("a".repeat(64), "another way")).not.toBe(v);
  });

  test("each force goes one further from the made version, known as current up to a limit", () => {
    const made = versionFor("a".repeat(64));
    let v = made;
    for (let n = 0; n < MOST_FORCES; n += 1) v = againOf(v);
    expect(forcedFrom(made, made)).toBe(true);
    expect(forcedFrom(againOf(againOf(made)), made)).toBe(true);
    expect(forcedFrom(v, made)).toBe(true);
    expect(forcedFrom(againOf(v), made)).toBe(false);
    expect(forcedFrom(versionFor("b".repeat(64)), made)).toBe(false);
  });

  test("never wider than the picture", () => {
    expect(widthsFor(3000)).toEqual([480, 960, 1600, 2400]);
    expect(widthsFor(1000)).toEqual([480, 960]);
    expect(widthsFor(300)).toEqual([300]);
  });

  test("HEIC goes through macOS's sips, and only there", () => {
    expect(needsSips("/x/a.HEIC")).toBe(true);
    expect(needsSips("/x/a.heif")).toBe(true);
    expect(needsSips("/x/a.jpg")).toBe(false);
    expect(readable("/x/a.jpg", "/tmp", "linux")).toBe("/x/a.jpg");
    expect(() => readable("/x/a.heic", "/tmp", "linux")).toThrow(/needs macOS's sips/);
  });

  test("the published facts, and nothing else", () => {
    expect(publishedArgs("/x/a.jpg", noFacts())).toEqual([
      "-tagsFromFile",
      "/x/a.jpg",
      "-IFD0:Make",
      "-IFD0:Model",
      "-ExifIFD:LensMake",
      "-ExifIFD:LensModel",
      "-ExifIFD:FocalLength",
      "-ExifIFD:FNumber",
      "-ExifIFD:ExposureTime",
      "-ExifIFD:ISO",
    ]);
    expect(
      publishedArgs("/x/a.jpg", { ...noFacts(), taken: "2024-12-28 09:25:01.50", town: "Ushuaia" }),
    ).toEqual(
      expect.arrayContaining([
        "-ExifIFD:DateTimeOriginal=2024:12:28 09:25:01",
        "-ExifIFD:SubSecTimeOriginal=50",
        "-XMP-photoshop:City=Ushuaia",
      ]),
    );
    // Who made it, its credit, its copyright and its license go into every copy.
    expect(
      publishedArgs(
        "/x/a.jpg",
        {
          ...noFacts(),
          creator: "Mark Kurtz",
          credit: "Mark for the trip",
          copyright: "© 2024 Mark Kurtz",
        },
        {
          license: "https://creativecommons.org/licenses/by-nc/4.0/",
          software: "Lightroom Classic",
        },
      ).slice(10),
    ).toEqual([
      "-IFD0:Artist=Mark Kurtz",
      "-IFD0:Copyright=© 2024 Mark Kurtz",
      "-IFD0:Software=Lightroom Classic",
      "-XMP-dc:Creator=Mark Kurtz",
      "-XMP-photoshop:Credit=Mark for the trip",
      "-XMP-dc:Rights=© 2024 Mark Kurtz",
      "-XMP-xmpRights:WebStatement=https://creativecommons.org/licenses/by-nc/4.0/",
      "-XMP-xmp:CreatorTool=Lightroom Classic",
    ]);
  });

  test("tags go in as Lightroom keywords, names once, and the people named", () => {
    expect(tagArgs(undefined)).toEqual([]);
    expect(
      tagArgs({
        who: ["Family|Ana", "Pets|Rex"],
        what: ["Animals|Birds|Penguin", "Ana"],
        scene: ["Landing"],
      }),
    ).toEqual([
      "-XMP-lr:HierarchicalSubject=Who|Family|Ana",
      "-XMP-lr:HierarchicalSubject=Who|Pets|Rex",
      "-XMP-lr:HierarchicalSubject=What|Animals|Birds|Penguin",
      "-XMP-lr:HierarchicalSubject=What|Ana",
      "-XMP-lr:HierarchicalSubject=Scene|Landing",
      "-XMP-dc:Subject=Ana",
      "-XMP-dc:Subject=Rex",
      "-XMP-dc:Subject=Penguin",
      "-XMP-dc:Subject=Landing",
      "-XMP-iptcExt:PersonInImage=Ana",
    ]);
  });
});

describe("web copies", { tags: ["sanity"], timeout: 30_000 }, () => {
  test("sized as shown, with a small preview", async () => {
    const d = scratch();
    const turned = await photo(
      d,
      "turned.jpg",
      { "IFD0:Orientation#": 6 },
      { width: 60, height: 40 },
    );
    expect(await sizeOf(turned)).toEqual({ width: 40, height: 60 });
    expect(await makePreview(turned)).toMatch(/^data:image\/webp;base64,/);
    await expect(makePreview(turned, [])).rejects.toThrow(/more than 600 bytes/);
    const noisy = join(d, "noisy.png");
    await sharp({
      create: {
        width: 16,
        height: 400,
        channels: 3,
        background: "#000",
        noise: { type: "gaussian", mean: 128, sigma: 60 },
      },
    }).toFile(noisy);
    await expect(makePreview(noisy, [100])).rejects.toThrow(/more than 600 bytes/);
    expect(readable(noisy, d)).toBe(noisy);
  });

  test("carry the camera, time, town and words, and no GPS, serial or owner", async () => {
    const d = scratch();
    const file = await photo(
      d,
      "a.jpg",
      {
        ...CAMERA,
        "IFD0:Artist": "Someone",
        "ExifIFD:FNumber": 8,
        "GPS:GPSLatitude": 54.8,
        "GPS:GPSLatitudeRef": "S",
        "XMP-iptcExt:LocationShownSublocation": "Main street",
      },
      { width: 1000, height: 500 },
    );
    const tool = new ExifTool();
    try {
      const copies = await makeCopies(
        tool,
        file,
        {
          ...noFacts(),
          taken: "2024-12-28 09:25:01",
          zone: "-03:00",
          town: "Ushuaia",
          state: "Tierra del Fuego",
          country: "Argentina",
          countryCode: "AR",
          title: "Gentoo",
          caption: "On the ice",
          alt: "A penguin",
        },
        d,
        { tags: { who: ["Ana"], what: ["Animals|Penguin"] }, software: "Lightroom Classic" },
      );
      expect(copies).toMatchObject({ width: 1000, height: 500 });
      expect(copies.files.map((f) => f.width)).toEqual([480, 960]);
      const tags = tagsOf((copies.files[0] as { file: string }).file, "-a");
      expect(tags).toMatchObject({
        "IFD0:Model": "Canon EOS R8",
        "ExifIFD:FNumber": 8,
        "ExifIFD:DateTimeOriginal": "2024:12:28 09:25:01",
        "ExifIFD:OffsetTimeOriginal": "-03:00",
        "XMP-photoshop:City": "Ushuaia",
        "XMP-dc:Title": "Gentoo",
        "XMP-iptcCore:AltTextAccessibility": "A penguin",
        "XMP-lr:HierarchicalSubject": ["Who|Ana", "What|Animals|Penguin"],
        "XMP-dc:Subject": ["Ana", "Penguin"],
        "XMP-iptcExt:PersonInImage": "Ana",
        "XMP-xmp:CreatorTool": "Lightroom Classic",
        "IFD0:Software": "Lightroom Classic",
      });
      const names = Object.keys(tags).join(" ");
      expect(names).not.toMatch(/GPS|Serial|Artist|Sublocation/);
    } finally {
      await tool.close();
    }
  });

  test("an exiftool error names the picture", async () => {
    const d = scratch();
    const file = await photo(d, "a.jpg");
    const tool = { run: async () => ({ out: "", err: "Error: no way\n" }) } as unknown as ExifTool;
    await expect(makeCopies(tool, file, noFacts(), d)).rejects.toThrow(
      /a\.jpg's copies: Error: no way/,
    );
  });
});
