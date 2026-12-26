// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What a client gallery's files keep of their picture: only what the site shows, never where it
// was taken, a serial or an owner, in any part of the file.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, describe, expect, test } from "vitest";
import { noFacts } from "../../../../src/meta/facts.ts";
import { ExifTool } from "../../../../src/shared/exiftool.ts";
import { checkClean, cleanPicture, kept, picturesEnd } from "../../../../src/sync/make/clean.ts";
import { makeCopies } from "../../../../src/sync/make/image.ts";
import {
  ADOBE_RGB,
  CAMERA,
  exif,
  hdrPhoto,
  photo,
  profiled,
  scratch,
  tagsOf,
  video,
} from "../../../helpers/media.ts";

const tool = new ExifTool();
afterAll(() => tool.close());

/** A JPEG of these bytes between its start and end markers. */
const jpeg = (...body: number[]): number[] => [0xff, 0xd8, ...body, 0xff, 0xd9];

/** A picture's upload, with no facts of its own. */
const source = (file: string) => ({
  file,
  kind: "image" as const,
  facts: noFacts(),
  info: undefined,
});

/** A file with a film saved after its end, as a phone's motion photo is. */
const motion = (picture: string, dir: string): string => {
  const film = video(dir, "motion.mp4", { "Keys:GPSCoordinates": "-62.97, -60.65" });
  writeFileSync(picture, Buffer.concat([readFileSync(picture), readFileSync(film)]));
  return picture;
};

describe("a client gallery's clean files", { tags: ["sanity"] }, () => {
  test("a motion photo loses the film after its end, and keeps its picture", async () => {
    const d = scratch();
    const file = motion(await photo(d, "m.jpg"), d);
    const out = join(d, "out.jpg");
    await cleanPicture(tool, source(file), file, out);
    // The film, its own location in it, is gone: nothing after the picture is left.
    expect(readFileSync(file).includes("ftyp")).toBe(true);
    expect(readFileSync(out).includes("ftyp")).toBe(false);
    expect(await sharp(out).raw().toBuffer()).toEqual(await sharp(file).raw().toBuffer());
  });

  test("an HDR motion photo keeps its gain map and loses its film", async () => {
    const d = scratch();
    const file = motion(await hdrPhoto(d, "h.jpg", {}, 1200), d);
    const out = join(d, "out.jpg");
    await cleanPicture(tool, source(file), file, out);
    expect((await sharp(out).metadata()).gainMap).toBeDefined();
    expect(readFileSync(out).includes("ftyp")).toBe(false);
  });

  test("an HDR photo whose gain map didn't survive is refused", async () => {
    const d = scratch();
    const file = await hdrPhoto(d, "h.jpg", {}, 1200);
    const strip = {
      run: async (args: readonly string[]) => {
        execFileSync("exiftool", [
          "-q",
          "-q",
          "-overwrite_original",
          "-trailer:all=",
          args.at(-1) as string,
        ]);
        return { out: "", err: "" };
      },
      json: async () => [],
    } as unknown as ExifTool;
    await expect(cleanPicture(strip, source(file), file, join(d, "out.jpg"))).rejects.toThrow(
      `${file}: its gain map didn't survive clearing its metadata, so this Sync stops before sending it; export it again`,
    );
  });

  test("a JPEG-compressed TIFF keeps its strips; a copy that no longer opens is refused", async () => {
    const d = scratch();
    const file = join(d, "j.tif");
    await sharp({ create: { width: 40, height: 30, channels: 3, background: "#468" } })
      .tiff({ compression: "jpeg" })
      .toFile(file);
    exif(["-q", "-overwrite_original", "-IFD0:HostComputer=Mark's Mac", file]);
    const out = join(d, "out.tif");
    await cleanPicture(tool, source(file), file, out);
    expect(await sharp(out).raw().toBuffer()).toEqual(await sharp(file).raw().toBuffer());
    expect(JSON.stringify(tagsOf(out, "-IFD0:all"))).not.toContain("Mac");
    // A file that doesn't open to its end (cut short) is no worse for its clean-up.
    const cut = await photo(d, "cut.jpg", {}, { width: 400, height: 300 });
    writeFileSync(cut, readFileSync(cut).subarray(0, 600));
    await expect(
      cleanPicture(tool, source(cut), cut, join(d, "cut-out.jpg")),
    ).resolves.toBeUndefined();
    // A clean-up that broke the picture stops it.
    const jpg = await photo(d, "b.jpg");
    const breaks = {
      run: async (args: readonly string[]) => {
        const at = args.at(-1) as string;
        writeFileSync(at, readFileSync(at).subarray(0, 200));
        return { out: "", err: "" };
      },
      json: async () => [],
    } as unknown as ExifTool;
    await expect(cleanPicture(breaks, source(jpg), jpg, join(d, "b-out.jpg"))).rejects.toThrow(
      `${jpg}: its copy for the client no longer opens as the same picture`,
    );
  });

  test("a TIFF's main folder keeps only what its pixels need", async () => {
    const d = scratch();
    const file = await profiled(d, "p.tif", ADOBE_RGB);
    exif([
      "-q",
      "-m",
      "-overwrite_original",
      "-IFD0:SerialNumber=0123",
      "-IFD0:CameraSerialNumber=4567",
      "-IFD0:OwnerName=Mark",
      "-IFD0:ProcessingSoftware=Scanner 2",
      "-IFD0:UniqueCameraModel=Canon EOS R8",
      "-IFD0:HostComputer=Mark's Mac",
      file,
    ]);
    const out = join(d, "out.tif");
    await cleanPicture(tool, source(file), file, out);
    const said = JSON.stringify(tagsOf(out, "-IFD0:all"));
    for (const gone of ["0123", "4567", "Mark", "Scanner", "Canon"])
      expect(said).not.toContain(gone);
    expect(await sharp(out).raw().toBuffer()).toEqual(await sharp(file).raw().toBuffer());
  });

  test("a file that still says where it was taken is refused", async () => {
    const d = scratch();
    const file = await photo(d, "g.jpg");
    exif(["-q", "-overwrite_original", "-GPS:GPSLatitude=40.7", "-GPS:GPSLatitudeRef=N", file]);
    await expect(checkClean(tool, "the export", file)).rejects.toThrow(
      /^the export: its copy for the client still says GPS:GPS\w+, .*GPS:GPSLatitude/,
    );
  });

  test("only what the site shows is kept: an app's own segment goes, anything else stops it", async () => {
    const d = scratch();
    const file = await photo(d, "k.jpg", CAMERA);
    exif(["-q", "-overwrite_original", "-Ducky:Copyright=Studio", "-Ducky:Comment=draft", file]);
    const out = join(d, "out.jpg");
    await cleanPicture(tool, source(file), file, out);
    expect(
      Object.keys(tagsOf(out, "-a", "-G1", "-s", "-ee3", "-all:all")).filter((t) => !kept(t)),
    ).toEqual([]);
    expect(JSON.stringify(tagsOf(out, "-Ducky:all"))).not.toContain("Studio");
    // A field the site doesn't show, even a harmless one, isn't sent.
    exif(["-q", "-overwrite_original", "-XMP-xmpMM:DocumentID=xmp.did:1234", out]);
    await expect(checkClean(tool, "the export", out)).rejects.toThrow(
      "the export: its copy for the client still says XMP-xmpMM:DocumentID",
    );
  });

  test("a layout group is kept for its layout, never for a place, a serial or an owner", () => {
    expect(
      ["Track1:ImageWidth", "QuickTime:Duration", "IFD1:ImageWidth", "MPImage2:MPImageLength"].map(
        kept,
      ),
    ).toEqual([true, true, true, true]);
    expect(
      [
        "Track3:GPSLatitude",
        "QuickTime:GPSCoordinates",
        "QuickTime:LocationInformation",
        "Track1:CameraSerialNumber",
        "MPImage2:OwnerName",
        "IFD1:ImageDescription",
      ].map(kept),
    ).toEqual([false, false, false, false, false, false]);
  });

  test("a TIFF with more pages keeps them, without their text", async () => {
    const d = scratch();
    const file = join(d, "pyr.tif");
    await sharp({ create: { width: 600, height: 400, channels: 3, background: "#468" } })
      .tiff({ pyramid: true, tile: true, compression: "deflate" })
      .toFile(file);
    exif([
      "-q",
      "-m",
      "-overwrite_original",
      "-IFD0:HostComputer=Mark's Mac",
      "-IFD1:ImageDescription=page",
      file,
    ]);
    const out = join(d, "out.tif");
    await cleanPicture(tool, source(file), file, out);
    const said = JSON.stringify(tagsOf(out, "-a", "-G1", "-s", "-all:all"));
    expect(said).not.toMatch(/Mac|page/);
    expect(said).toMatch(/IFD1:ImageWidth/);
    expect(await sharp(out).raw().toBuffer()).toEqual(await sharp(file).raw().toBuffer());
  });

  test("the site's own copies hold only what the site shows", async () => {
    const d = scratch();
    const hdr = await hdrPhoto(d, "h.jpg", CAMERA, 1200);
    const facts = { ...noFacts(), taken: "2026-06-14 15:00:00", town: "Boston", what: ["Dog"] };
    const made = await makeCopies(
      tool,
      hdr,
      facts,
      scratch(),
      { tags: { what: ["Dog"] } },
      { hdr: true },
    );
    for (const c of [...made.files, ...(made.hdr ?? [])])
      expect(
        Object.keys(tagsOf(c.file, "-a", "-G1", "-s", "-ee3", "-all:all")).filter((t) => !kept(t)),
      ).toEqual([]);
  });

  test("where a JPEG's pictures end, marker by marker", () => {
    // A segment, fill bytes, a scan with a stuffed 0xff and a restart, then the end.
    const one = jpeg(
      0xff,
      0xe0,
      0x00,
      0x04,
      0xaa,
      0xbb,
      0xff,
      0xff,
      0x01,
      0xff,
      0xda,
      0x00,
      0x02,
      0x12,
      0xff,
      0x00,
      0x34,
      0xff,
      0xd3,
      0x56,
    );
    const two = [...one, ...jpeg(0xff, 0xd0)];
    expect(picturesEnd(Uint8Array.from([...two, 0x00, 0x00, 0x00, 0x18]))).toBe(two.length);
    // Not a JPEG, or one cut short, ends where the file does.
    expect(picturesEnd(Uint8Array.from([1, 2, 3]))).toBe(3);
    expect(picturesEnd(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]))).toBe(6);
    expect(picturesEnd(Uint8Array.from([0xff, 0xd8, 0x00, 0x00]))).toBe(4);
  });
});
