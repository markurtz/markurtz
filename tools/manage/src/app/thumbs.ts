// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Thumbnails and previews, made when the page first asks and kept in the folder's cache: a
 * picture's own pixels, a RAW's (or HEIC's) embedded preview, a film's first frame, a PDF's first
 * page. Each is a WebP named after the file's name, size and time, so a changed file gets a new one.
 * An HDR photo (a JPEG with a gain map) also has an HDR preview, the full-window size as a JPEG
 * that keeps the gain map, for the preview's HDR side.
 *
 * @module
 */

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { kindOf } from "../meta/files.ts";
import type { ExifTool } from "../shared/exiftool.ts";
import { withScratch } from "../shared/run.ts";
import { InputError } from "../shared/job.ts";
import { HDR_QUALITY, hasGainMap } from "../sync/make/image.ts";
import { drawCover } from "../sync/make/pdf.ts";
import { CACHE_DIR, stampOf, type Stamp } from "./cache.ts";

const run = promisify(execFile);

/**
 * The sizes the page asks for: the grid's thumbnails, the full-window preview, and an HDR photo's
 * full-window preview in HDR.
 */
export const SIZES = { thumb: 480, preview: 2048, hdr: 2048 } as const;

/** A size the page asks for. */
export type Size = keyof typeof SIZES;

/** The embedded pictures a RAW or HEIC may have, largest first. */
const EMBEDDED = ["JpgFromRaw", "PreviewImage", "ThumbnailImage"];

/** How far to turn an embedded picture, by the file's EXIF orientation. */
const TURN: Readonly<Record<number, number>> = { 3: 180, 6: 90, 8: 270 };

/** A thumbnail's file name: the file's name, size and time; the HDR preview is a JPEG. */
export const thumbName = (file: string, stamp: Stamp, size: Size): string =>
  `${createHash("sha256")
    .update(`${basename(file)}\n${stamp.size}\n${stamp.mtime}`)
    .digest("hex")
    .slice(0, 24)}-${size}.${size === "hdr" ? "jpg" : "webp"}`;

/** A thumbnail's media type, by its size. */
export const thumbType = (size: Size): string => (size === "hdr" ? "image/jpeg" : "image/webp");

/** Makes an HDR photo's HDR preview: the gain map kept, as the site's HDR copies keep it. */
const hdrPreview = async (file: string, out: string): Promise<void> => {
  if (!(await hasGainMap(file))) throw new InputError(`${basename(file)} has no HDR to show`);
  await sharp(file)
    .autoOrient()
    .resize({
      width: SIZES.hdr,
      height: SIZES.hdr,
      fit: "inside",
      withoutEnlargement: true,
    })
    .keepIccProfile()
    .keepGainMap()
    .jpeg({ quality: HDR_QUALITY })
    .toFile(out);
};

/** The pixels a thumbnail is made from, and how far to turn them. */
const sourceOf = async (
  tool: ExifTool,
  file: string,
  dir: string,
): Promise<{ input: string | Buffer; turn?: number }> => {
  const kind = kindOf(file);
  if (kind === "video") {
    const frame = join(dir, "frame.png");
    await run(process.env["MEDIA_FFMPEG"] ?? "ffmpeg", [
      "-v",
      "error",
      "-i",
      file,
      "-frames:v",
      "1",
      frame,
    ]);
    return { input: frame };
  }
  if (kind === "pdf") return { input: await drawCover(file, dir) };
  if (kind === "raw" || /\.hei[cf]$/i.test(file)) {
    const [row = {}] = await tool.json<Record<string, unknown>>(["-n", "-IFD0:Orientation", file]);
    const turn = TURN[Number(row["Orientation"])];
    for (const tag of EMBEDDED) {
      // oxlint-disable-next-line no-await-in-loop -- the largest picture the file has
      const { stdout } = await run(
        process.env["MEDIA_EXIFTOOL"] ?? "exiftool",
        ["-b", `-${tag}`, file],
        {
          encoding: "buffer",
          maxBuffer: 256 * 1024 ** 2,
        },
      );
      if (stdout.length) return turn === undefined ? { input: stdout } : { input: stdout, turn };
    }
    throw new Error(`${basename(file)} has no picture in it to show`);
  }
  return { input: file };
};

/**
 * Where a folder's thumbnails are kept: in its cache, or in the system's scratch folder when the
 * folder can't be written (a read-only card, a locked folder), so its pictures still show.
 */
const thumbsDir = (folder: string): string => {
  const own = join(folder, CACHE_DIR, "thumbs");
  try {
    mkdirSync(own, { recursive: true });
    accessSync(own, constants.W_OK);
    return own;
  } catch {
    const aside = join(
      tmpdir(),
      "media-thumbs",
      createHash("sha256").update(folder).digest("hex").slice(0, 16),
    );
    mkdirSync(aside, { recursive: true });
    return aside;
  }
};

/** Pictures being made, so two asks for one share the work. */
const making = new Map<string, Promise<string>>();

/**
 * A file's thumbnail or preview, made if the cache lacks it.
 *
 * @returns The WebP's path.
 */
export const thumbOf = (tool: ExifTool, file: string, size: Size): Promise<string> => {
  const stamp = stampOf(file);
  if (!stamp) return Promise.reject(new Error(`${file} is gone`));
  const out = join(thumbsDir(dirname(file)), thumbName(file, stamp, size));
  if (existsSync(out)) return Promise.resolve(out);
  let made = making.get(out);
  if (!made) {
    made = withScratch("media-thumb", async (dir) => {
      if (size === "hdr") {
        await hdrPreview(file, `${out}.tmp`);
        renameSync(`${out}.tmp`, out);
        return out;
      }
      const { input, turn } = await sourceOf(tool, file, dir);
      const image = turn === undefined ? sharp(input).rotate() : sharp(input).rotate(turn);
      await image
        .resize({
          width: SIZES[size],
          height: SIZES[size],
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 78 })
        // Written aside, then moved in: a launch stopped mid-write leaves no broken thumbnail.
        .toFile(`${out}.tmp`);
      renameSync(`${out}.tmp`, out);
      return out;
    }).finally(() => making.delete(out));
    making.set(out, made);
  }
  return made;
};

/** Deletes a folder's thumbnails of files that changed or are gone. */
export const pruneThumbs = (folder: string, files: readonly string[]): number => {
  const dir = join(folder, CACHE_DIR, "thumbs");
  if (!existsSync(dir)) return 0;
  const keep = new Set(
    files.flatMap((f) => {
      const stamp = stampOf(f);
      return stamp ? Object.keys(SIZES).map((s) => thumbName(f, stamp, s as Size)) : [];
    }),
  );
  const stale = readdirSync(dir).filter((n) => !keep.has(n));
  for (const n of stale) rmSync(join(dir, n), { force: true });
  return stale.length;
};
