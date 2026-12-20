// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Fixture files for the meta tests, made small at test time and tagged with exiftool as a
// camera, a phone and Lightroom would tag them: JPEG and PNG exports, an HDR JPEG with a gain map
// (from a test pattern), a Canon RAW (a minimal CR3: its file type box, a Canon box and an empty
// movie), a short MP4 or MOV, and a one-page PDF.
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";

/** The tests' fixtures folder. */
export const FIXTURES = join(import.meta.dirname, "../fixtures");

/** A new empty folder. */
export const scratch = (): string => mkdtempSync(join(tmpdir(), "media-meta-"));

/** Runs exiftool and returns what it printed. */
export const exif = (args: string[]): string =>
  execFileSync("exiftool", args, { encoding: "utf8" });

/** A file's tags as exiftool reads them (-n -G1). */
export const tagsOf = (file: string, ...tags: string[]): Record<string, unknown> =>
  (JSON.parse(exif(["-j", "-n", "-G1", ...tags, file])) as Record<string, unknown>[])[0] ?? {};

/** Assignments to tag a fixture with. */
export type Tags = Readonly<Record<string, string | number | readonly string[]>>;

/** Writes tags into a file. */
export const tag = (file: string, tags: Tags): string => {
  const args = Object.entries(tags).flatMap(([k, v]) =>
    Array.isArray(v) ? v.map((x) => `-${k}=${x}`) : [`-${k}=${v as string | number}`],
  );
  if (args.length) exif(["-q", "-m", "-overwrite_original", ...args, file]);
  return file;
};

/** A camera's EXIF: a Canon EOS R8 with its serial. */
export const CAMERA = {
  "IFD0:Make": "Canon",
  "IFD0:Model": "Canon EOS R8",
  "ExifIFD:SerialNumber": "123456789012",
};

/** A JPEG (or another type sharp makes, by its extension) with these tags. */
export const picture = async (
  dir: string,
  name: string,
  tags: Tags = {},
  icc = false,
): Promise<string> => {
  const file = join(dir, name);
  const image = sharp({ create: { width: 48, height: 32, channels: 3, background: "#2c7a78" } });
  await (icc ? image.withIccProfile("srgb") : image).toFile(file);
  return tag(file, tags);
};

/** A picture of its own color and size, so its pixels' fingerprint is its own. */
export const photo = async (
  dir: string,
  name: string,
  tags: Tags = {},
  look: { color?: string; width?: number; height?: number } = {},
): Promise<string> => {
  const file = join(dir, name);
  await sharp({
    create: {
      width: look.width ?? 48,
      height: look.height ?? 32,
      channels: 3,
      background: look.color ?? "#2c7a78",
    },
  }).toFile(file);
  return tag(file, tags);
};

/** A number as ICC's s15Fixed16. */
const fixed = (n: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeInt32BE(Math.round(n * 65_536));
  return b;
};

/** Bytes padded to ICC's four-byte steps. */
const pad = (buf: Buffer): Buffer => Buffer.concat([buf, Buffer.alloc((4 - (buf.length % 4)) % 4)]);

/** An ICC tag's XYZ value. */
const xyz = (x: number, y: number, z: number): Buffer =>
  Buffer.concat([Buffer.from("XYZ \0\0\0\0", "latin1"), fixed(x), fixed(y), fixed(z)]);

/**
 * A small ICC 2 matrix profile by name: an RGB space by its primaries (adapted to D50) and one
 * gamma, enough for color management to read and convert from. The test's Adobe RGB and ProPhoto
 * stand-ins are made from their published numbers, so no profile file ships with the tests.
 */
export const iccProfile = (
  name: string,
  primaries: readonly [readonly number[], readonly number[], readonly number[]],
  gamma: number,
): Buffer => {
  const text = Buffer.from(`${name}\0`, "latin1");
  const desc = Buffer.concat([
    Buffer.from("desc\0\0\0\0", "latin1"),
    Buffer.from([0, 0, 0, text.length]),
    text,
    Buffer.alloc(4 + 4 + 2 + 1 + 67),
  ]);
  const curve = Buffer.concat([
    Buffer.from("curv\0\0\0\0", "latin1"),
    Buffer.from([0, 0, 0, 1, Math.floor(gamma), Math.round((gamma % 1) * 256)]),
    Buffer.alloc(2),
  ]);
  const [r, g, b] = primaries.map(([x, y, z]) => xyz(x as number, y as number, z as number));
  const tags: [string, Buffer][] = [
    ["desc", desc],
    ["wtpt", xyz(0.9642, 1, 0.8249)],
    ["rXYZ", r as Buffer],
    ["gXYZ", g as Buffer],
    ["bXYZ", b as Buffer],
    ["rTRC", curve],
    ["gTRC", curve],
    ["bTRC", curve],
  ];
  let at = 128 + 4 + tags.length * 12;
  const table: Buffer[] = [];
  const data: Buffer[] = [];
  for (const [sig, value] of tags) {
    const entry = Buffer.alloc(12);
    entry.write(sig, 0, "latin1");
    entry.writeUInt32BE(at, 4);
    entry.writeUInt32BE(value.length, 8);
    table.push(entry);
    data.push(pad(value));
    at += pad(value).length;
  }
  const count = Buffer.alloc(4);
  count.writeUInt32BE(tags.length);
  const header = Buffer.alloc(128);
  header.writeUInt32BE(at, 0);
  header.writeUInt32BE(0x02_10_00_00, 8);
  header.write("mntrRGB XYZ ", 12, "latin1");
  header.write("acsp", 36, "latin1");
  fixed(0.9642).copy(header, 68);
  fixed(1).copy(header, 72);
  fixed(0.8249).copy(header, 76);
  return Buffer.concat([header, count, ...table, ...data]);
};

/** Adobe RGB (1998), from its published primaries adapted to D50. */
export const ADOBE_RGB = iccProfile(
  "Adobe RGB (1998)",
  [
    [0.6097, 0.3111, 0.0195],
    [0.2053, 0.6257, 0.0609],
    [0.1492, 0.0632, 0.7446],
  ],
  2.2,
);

/** ProPhoto RGB, from its published primaries. */
export const PROPHOTO_RGB = iccProfile(
  "ProPhoto RGB",
  [
    [0.7977, 0.288, 0],
    [0.1352, 0.7119, 0],
    [0.0313, 0.0001, 0.8249],
  ],
  1.8,
);

/**
 * A picture in a color profile: a saturated red tagged with the profile, as Lightroom exports in
 * it; `srgb` and `p3` are sharp's own. A 16-bit TIFF when the name ends in .tif.
 */
export const profiled = async (
  dir: string,
  name: string,
  profile: Buffer | "srgb" | "p3",
  look: { width?: number; height?: number } = {},
): Promise<string> => {
  const file = join(dir, name);
  // The profile file goes elsewhere, so a folder of pictures holds only them.
  const icc =
    typeof profile === "string" ? profile : join(mkdtempSync(join(tmpdir(), "icc-")), "p.icc");
  if (typeof profile !== "string") writeFileSync(icc, profile);
  const image = sharp({
    create: {
      width: look.width ?? 48,
      height: look.height ?? 32,
      channels: 3,
      background: "#d01010",
    },
  }).withIccProfile(icc, { attach: true });
  await (
    /\.tiff?$/i.test(name)
      ? image.toColourspace("rgb16").tiff({ compression: "deflate" })
      : image.jpeg({ quality: 92 })
  ).toFile(file);
  return file;
};

/** A test pattern with an ISO 21496-1 gain map, as an HDR export from Lightroom has. */
export const HDR_PATTERN = join(FIXTURES, "hdr-pattern.jpg");

/**
 * An HDR JPEG (with a gain map) this wide, from the test pattern, with these tags. sharp makes the
 * gain map anew for the new size.
 */
export const hdrPhoto = async (
  dir: string,
  name: string,
  tags: Tags = {},
  width = 64,
): Promise<string> => {
  const file = join(dir, name);
  await sharp(HDR_PATTERN).withGainMap().resize({ width }).jpeg({ quality: 80 }).toFile(file);
  return tag(file, tags);
};

/** An ISO media box. */
const box = (type: string, body: Buffer): Buffer => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + body.length);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, body]);
};

/** A big-endian 32-bit number. */
const u32 = (n: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};

/** A minimal Canon RAW: exiftool reads and writes it like the real thing. */
export const raw = (dir: string, name: string, tags: Tags = {}): string => {
  const mvhd = Buffer.concat([
    Buffer.alloc(12),
    u32(1000),
    u32(0),
    u32(0x10000),
    Buffer.from([1, 0]),
    Buffer.alloc(70),
    u32(2),
  ]);
  const tiff = Buffer.from("49492a00080000000000000000000000", "hex");
  const canon = box(
    "uuid",
    Buffer.concat([Buffer.from("85c0b687820f11e08111f4ce462b6a48", "hex"), box("CMT1", tiff)]),
  );
  const file = join(dir, name);
  writeFileSync(
    file,
    Buffer.concat([
      box("ftyp", Buffer.concat([Buffer.from("crx "), u32(1), Buffer.from("crx isom")])),
      box("moov", Buffer.concat([canon, box("mvhd", mvhd)])),
      box("mdat", Buffer.alloc(16)),
    ]),
  );
  return tag(file, tags);
};

/** Lightroom's sidecar for a RAW, from the fixture (rated 4, Green, What|Birds|Penguin). */
export const sidecar = (dir: string, name: string, tags: Tags = {}): string => {
  const file = join(dir, name);
  copyFileSync(join(FIXTURES, "IMG_0001.xmp"), file);
  return tag(file, tags);
};

/** A fifth of a second of video (or as long as asked), MP4 or MOV by its extension. */
export const video = (
  dir: string,
  name: string,
  tags: Tags = {},
  look: { color?: string; width?: number; height?: number; seconds?: number } = {},
): string => {
  const file = join(dir, name);
  const size = `${look.width ?? 64}x${look.height ?? 36}`;
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    `color=c=${look.color ?? "teal"}:s=${size}:d=${look.seconds ?? 0.2}`,
    "-pix_fmt",
    "yuv420p",
    file,
  ]);
  return tag(file, tags);
};

/**
 * A stand-in for poppler's pdftoppm, for MEDIA_PDFTOPPM: it "draws" any PDF's first page as the
 * same 300 by 400 picture, so PDF covers can be tested where poppler isn't installed.
 *
 * @returns The stand-in's path.
 */
export const fakePdftoppm = async (): Promise<string> => {
  const dir = scratch();
  const png = join(dir, "page.png");
  await sharp({ create: { width: 300, height: 400, channels: 3, background: "#f4f1ea" } })
    .png()
    .toFile(png);
  const script = join(dir, "pdftoppm");
  // Its last word is where the PNG goes, without the .png.
  writeFileSync(script, `#!/bin/sh\nfor last; do :; done\ncp '${png}' "$last.png"\n`);
  chmodSync(script, 0o755);
  return script;
};

/** A one-page PDF with a sound cross-reference table. */
export const pdf = (dir: string, name: string, tags: Tags = {}): string => {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) body += `${String(o).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const file = join(dir, name);
  writeFileSync(file, body);
  return tag(file, tags);
};

/** A file the toolkit uploads as it is, such as a 3MF print. */
export const other = (dir: string, name: string): string => {
  const file = join(dir, name);
  writeFileSync(file, "PK\u0003\u0004 not really a zip");
  return file;
};
