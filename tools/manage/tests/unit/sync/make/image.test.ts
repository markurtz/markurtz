// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A picture's web copies: their sizes, their preview, and only the published facts in them.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, test } from "vitest";
import { noFacts } from "../../../../src/meta/facts.ts";
import { ExifTool } from "../../../../src/shared/exiftool.ts";
import {
  hasGainMap,
  hdrCopies,
  HDR_QUALITY,
  MADE,
  MADE_HDR,
  MADE_P3,
  makeCopies,
  makePreview,
  webCopies,
  needsSips,
  publishedArgs,
  tagArgs,
  readable,
  sizeOf,
  versionFor,
  againOf,
  forcedFrom,
  widthsFor,
} from "../../../../src/sync/make/image.ts";
import type { RecordFile } from "@markurtz/media-contract/records";
import { MADE_BY, madeFor, sendFile, versionOf } from "../../../../src/sync/send.ts";
import type { Upload } from "../../../../src/sync/record.ts";
import { localStorage } from "../../../../src/storage.ts";
import { hdrFile, imageFile } from "@markurtz/media-contract/files";
import { profileName } from "../../../../src/sync/make/color.ts";
import {
  ADOBE_RGB,
  CAMERA,
  hdrPhoto,
  HDR_PATTERN,
  photo,
  profiled,
  scratch,
  tagsOf,
} from "../../../helpers/media.ts";

const MOST_FORCES = 256;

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

  test("HEIC goes through macOS's sips, and only there", async () => {
    expect(needsSips("/x/a.HEIC")).toBe(true);
    expect(needsSips("/x/a.heif")).toBe(true);
    expect(needsSips("/x/a.jpg")).toBe(false);
    expect(await readable("/x/a.jpg", "/tmp", "linux")).toBe("/x/a.jpg");
    await expect(readable("/x/a.heic", "/tmp", "linux")).rejects.toThrow(/needs macOS's sips/);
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
    expect(await readable(noisy, d)).toBe(noisy);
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

/** A file's color profile, by name. */
const nameOf = async (file: string): Promise<string | undefined> => {
  const { icc } = await sharp(file).metadata();
  return icc ? profileName(icc) : undefined;
};

describe("wide color", { tags: ["sanity"], timeout: 30_000 }, () => {
  test("a wide picture's copies turn into Display P3 and take their own version", async () => {
    const d = scratch();
    const adobe = await profiled(d, "a.jpg", ADOBE_RGB, { width: 600, height: 400 });
    const p3 = await profiled(d, "p.jpg", "p3", { width: 600, height: 400 });
    const wide = await webCopies(adobe, scratch(), { wide: true });
    expect(await nameOf((wide.files[0] as { file: string }).file)).toMatch(/P3|sP3C/);
    const kept = await webCopies(p3, scratch());
    expect(await nameOf((kept.files[0] as { file: string }).file)).toBe(await nameOf(p3));
    expect(madeFor({ kind: "image", wide: true })).toBe(`${MADE}${MADE_P3}`);
    expect(madeFor({ kind: "image", hdr: true, wide: true })).toBe(`${MADE_HDR}${MADE_P3}`);
    expect(madeFor({ kind: "pdf", wide: true })).toBe(MADE_BY.pdf);
    const entry = { n: 1, kind: "image", name: "a.jpg" } as RecordFile;
    expect(versionOf({ fingerprint: "a".repeat(64), kind: "image", wide: true }, entry)).not.toBe(
      versionOf({ fingerprint: "a".repeat(64), kind: "image" }, entry),
    );
  });

  test("a wide HDR picture's HDR copies turn into Display P3 and keep the gain map", async () => {
    const d = scratch();
    const file = await hdrPhoto(d, "hdr.jpg", {}, 600);
    const [copy] = await hdrCopies(file, d, [480], "wide");
    const m = await sharp((copy as { file: string }).file).metadata();
    expect(m.gainMap).toBeDefined();
    expect(profileName(m.icc as Buffer)).toMatch(/P3|sP3C/);
  });
});

describe("HDR pictures", () => {
  test(
    "an HDR copy of a picture with no gain map to keep is refused",
    { tags: ["sanity"] },
    async () => {
      const d = scratch();
      const sdr = await photo(d, "sdr.jpg", {}, { width: 600, height: 400 });
      await expect(hdrCopies(sdr, d, [480])).rejects.toThrow(
        `the HDR copy of ${sdr} at 480 lost its gain map`,
      );
    },
  );

  test(
    "an HDR picture's copies go up beside the WebP, as JPEGs",
    { tags: ["regression"], timeout: 30_000 },
    async () => {
      const d = scratch();
      const file = await hdrPhoto(d, "hdr.jpg", {}, 1000);
      const host = scratch();
      const storage = localStorage(host);
      const tool = new ExifTool();
      try {
        const u = {
          file,
          name: "hdr.jpg",
          fingerprint: "a".repeat(64),
          kind: "image",
          facts: noFacts(),
          exposure: {},
          hdr: true,
        } as unknown as Upload;
        const entry = { n: 1, kind: "image", name: "hdr.jpg" } as RecordFile;
        const made = await sendFile(tool, storage, "a/01", u, entry);
        expect(made).toMatchObject({ hdr: true, widths: [480, 960] });
        for (const w of [480, 960]) {
          // oxlint-disable-next-line no-await-in-loop -- two small reads
          expect(await storage.has(imageFile("a/01", made.version, w))).toBe(true);
          // oxlint-disable-next-line no-await-in-loop -- two small reads
          expect(await hasGainMap(join(host, hdrFile("a/01", made.version, w)))).toBe(true);
        }
      } finally {
        await tool.close();
      }
    },
  );

  test("only a JPEG with a gain map counts as HDR", { tags: ["sanity"] }, async () => {
    const d = scratch();
    expect(await hasGainMap(HDR_PATTERN)).toBe(true);
    expect(await hasGainMap(await photo(d, "sdr.jpg"))).toBe(false);
    // Another type with HDR, or a file that isn't a picture, is SDR here.
    expect(await hasGainMap(join(d, "a.heic"))).toBe(false);
    const broken = join(d, "broken.jpg");
    writeFileSync(broken, "not a picture");
    expect(await hasGainMap(broken)).toBe(false);
  });

  test(
    "an HDR picture's copies are made their own way, so only it takes a new version",
    {
      tags: ["sanity"],
    },
    () => {
      expect(MADE_HDR).toBe(`${MADE}+hdr-jpeg-q${HDR_QUALITY}-gain-map`);
      expect(versionFor("a".repeat(64), MADE_HDR)).not.toBe(versionFor("a".repeat(64)));
      expect(madeFor({ kind: "image", hdr: true })).toBe(MADE_HDR);
      expect(madeFor({ kind: "image" })).toBe(MADE);
      // A film is never HDR here: an HDR film doesn't go up at all.
      expect(madeFor({ kind: "video", hdr: true })).toBe(MADE_BY.video);
      const entry = { n: 1, kind: "image", name: "a.jpg" } as RecordFile;
      const sdr = versionOf({ fingerprint: "a".repeat(64), kind: "image" }, entry);
      expect(versionOf({ fingerprint: "a".repeat(64), kind: "image", hdr: false }, entry)).toBe(
        sdr,
      );
      expect(versionOf({ fingerprint: "a".repeat(64), kind: "image", hdr: true }, entry)).not.toBe(
        sdr,
      );
    },
  );

  test(
    "an HDR picture gets a gain-map JPEG at each of its widths, beside the WebP",
    {
      tags: ["regression"],
    },
    async () => {
      const d = scratch();
      const file = await hdrPhoto(d, "hdr.jpg", {}, 2600);
      const tool = new ExifTool();
      try {
        const copies = await makeCopies(tool, file, noFacts(), d, {}, { hdr: true });
        expect(copies.files.map((f) => f.width)).toEqual([480, 960, 1600, 2400]);
        expect(copies.hdr?.map((f) => f.width)).toEqual([480, 960, 1600, 2400]);
        for (const c of copies.hdr ?? []) {
          // oxlint-disable-next-line no-await-in-loop -- four small reads
          const m = await sharp(c.file).metadata();
          expect(m).toMatchObject({ format: "jpeg", width: c.width });
          expect(m.gainMap).toBeDefined();
        }
        // An SDR picture, or one not asked for HDR, gets the WebP alone.
        expect((await makeCopies(tool, file, noFacts(), scratch())).hdr).toBeUndefined();
      } finally {
        await tool.close();
      }
    },
  );

  test(
    "HDR copies keep the gain map and only the published facts",
    {
      tags: ["regression"],
    },
    async () => {
      const d = scratch();
      const file = await hdrPhoto(d, "hdr.jpg", {
        ...CAMERA,
        "IFD0:Artist": "Someone",
        "GPS:GPSLatitude": 54.8,
        "GPS:GPSLatitudeRef": "S",
        "XMP-iptcExt:LocationShownSublocation": "Main street",
        "XMP-photoshop:History": "edited",
        "XMP-mwg-rs:RegionName": "Ana",
        "XMP-aux:OwnerName": "Owner",
      });
      const tool = new ExifTool();
      try {
        const copies = await makeCopies(
          tool,
          file,
          { ...noFacts(), title: "Gentoo", alt: "A penguin", creator: "Mark Kurtz" },
          d,
          {},
          { hdr: true },
        );
        const [hdr] = copies.hdr ?? [];
        const at = (hdr as { file: string }).file;
        expect((await sharp(at).metadata()).gainMap).toBeDefined();
        const tags = tagsOf(at, "-a");
        expect(tags).toMatchObject({
          "IFD0:Model": "Canon EOS R8",
          "IFD0:Artist": "Mark Kurtz",
          "XMP-dc:Title": "Gentoo",
          "XMP-iptcCore:AltTextAccessibility": "A penguin",
          "APP2:UniformResourceName": "urn:iso:std:iso:ts:21496:-1",
        });
        expect(Object.keys(tags).join(" ")).not.toMatch(
          /GPS|Serial|Owner|History|Region|Sublocation/,
        );
        // The gain map itself is a picture of its own: it carries none of them either.
        const map = join(d, "map.jpg");
        writeFileSync(map, execFileSync("exiftool", ["-b", "-MPImage2", at]));
        expect(Object.keys(tagsOf(map, "-a")).join(" ")).not.toMatch(
          /GPS|Serial|Owner|History|Region|Sublocation|Artist|Model/,
        );
      } finally {
        await tool.close();
      }
    },
  );

  test(
    "a lost gain map stops the picture rather than sending SDR as HDR",
    {
      tags: ["regression"],
    },
    async () => {
      const d = scratch();
      const file = await hdrPhoto(d, "hdr.jpg");
      // An exiftool that strips everything stands in for one that drops the gain map.
      const strip = {
        run: async (args: string[]) => {
          execFileSync("exiftool", [
            "-q",
            "-q",
            "-m",
            "-overwrite_original",
            "-all=",
            ...args.filter((a) => a.startsWith("/")),
          ]);
          return { out: "", err: "" };
        },
      } as unknown as ExifTool;
      await expect(makeCopies(strip, file, noFacts(), d, {}, { hdr: true })).rejects.toThrow(
        /dropped the gain map from .*hdr\.jpg's HDR copy/,
      );
    },
  );
});
