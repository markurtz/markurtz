// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A film's web copies: H.264 MP4s that start playing before they finish loading (faststart), at
 * 1080p and, for a film that big, at 4K, plus a poster from its first second and the poster's
 * blurred preview. Copies start with no metadata at all; then what the site shows is written back
 * in XMP, as a picture's copies have it (see {@link filmArgs}). So a film's GPS, camera serial
 * and edit history never leave the Mac.
 *
 * ffmpeg and ffprobe come with this folder's tools (MANAGE_FFMPEG and MANAGE_FFPROBE name others).
 *
 * @module
 */

import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { FILM_COPIES } from "@markurtz/media-contract/files";
import type { FileInfo, Facts } from "../../meta/facts.ts";
import { exifDate, hundredthsOf } from "../../meta/times.ts";
import { makePreview, sharedArgs, type Published } from "./image.ts";

const run = promisify(execFile);

/** The H.264 quality each copy is made at (lower is better): 4K can take a little less. */
const CRF: Readonly<Record<(typeof FILM_COPIES)[number], number>> = { 1080: 20, 2160: 22 };

/** The audio's bit rate. */
const AUDIO = "160k";

/**
 * How film copies are made. A new way gives every film a new version, so a rerun remakes its
 * copies under new addresses.
 */
export const MADE_VIDEO = `h264-crf${CRF[1080]}-${CRF[2160]}-faststart-no-metadata`;

/** What ffprobe says of a film. */
export interface Probe {
  /** Its size as it plays, turned the way it is meant to be seen. */
  readonly width: number;
  readonly height: number;
  readonly seconds: number;
  /** Whether it is HDR (PQ or HLG), which the copies can't keep. */
  readonly hdr: boolean;
}

/** The transfers HDR films use: PQ and HLG. */
const HDR_TRANSFERS = new Set(["smpte2084", "arib-std-b67"]);

/** ffprobe's answer, as far as it is read. */
interface ProbeJson {
  readonly streams?: readonly {
    readonly width?: number;
    readonly height?: number;
    readonly color_transfer?: string;
    readonly side_data_list?: readonly { readonly rotation?: number }[];
  }[];
  readonly format?: { readonly duration?: string };
}

/** A film's length in seconds, or zero when ffprobe gives none ("N/A") or one below zero. */
const secondsOf = (duration: unknown): number => {
  const s = Number(duration);
  return Number.isFinite(s) && s > 0 ? s : 0;
};

/** Reads a film's size, length and range from ffprobe's JSON. */
export const probeOf = (json: string): Probe => {
  const answer = JSON.parse(json) as ProbeJson;
  const v = answer.streams?.[0];
  if (!v?.width || !v.height) throw new Error("it has no picture");
  const turned = Math.abs(v.side_data_list?.find((d) => d.rotation)?.rotation ?? 0) % 180 === 90;
  return {
    width: turned ? v.height : v.width,
    height: turned ? v.width : v.height,
    seconds: secondsOf(answer.format?.duration),
    hdr: HDR_TRANSFERS.has(v.color_transfer ?? ""),
  };
};

/** Asks ffprobe about a film. */
export const probe = async (file: string): Promise<Probe> => {
  const { stdout } = await run(process.env["MANAGE_FFPROBE"] ?? "ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width,height,color_transfer:stream_side_data=rotation:format=duration",
    "-of",
    "json",
    file,
  ]);
  return probeOf(stdout);
};

/**
 * The exiftool arguments that write what a film's copies may say, in XMP: its camera and lens,
 * the time it was taken and its zone, and what a picture's copies share ({@link sharedArgs}).
 */
export const filmArgs = (
  info: Pick<FileInfo, "make" | "model" | "lens"> | undefined,
  facts: Facts,
  more: Published = {},
): string[] => {
  const args: string[] = [];
  const put = (tag: string, value: string | undefined): void => {
    if (value !== undefined) args.push(`-${tag}=${value}`);
  };
  put("XMP-tiff:Make", info?.make);
  put("XMP-tiff:Model", info?.model);
  put("XMP-exifEX:LensModel", info?.lens);
  if (facts.taken) {
    const hundredths = hundredthsOf(facts.taken);
    put(
      "XMP-exif:DateTimeOriginal",
      `${exifDate(facts.taken)}${hundredths ? `.${hundredths}` : ""}${facts.zone ?? ""}`,
    );
  }
  return [...args, ...sharedArgs(facts, more)];
};

/** A length as the record keeps it: m:ss, at least a second. */
export const durationText = (seconds: number): string => {
  const s = Math.max(1, Math.round(secondsOf(seconds)));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** The copies a film gets: 1080p always (never made larger than the film), and 4K when it is. */
export const copiesFor = (p: Pick<Probe, "width" | "height">): (typeof FILM_COPIES)[number][] => {
  const short = Math.min(p.width, p.height);
  return FILM_COPIES.filter((c) => c === FILM_COPIES[0] || c <= short);
};

/** The nearest even number, as H.264 wants. */
const even = (n: number): number => Math.max(2, 2 * Math.round(n / 2));

/** One copy's size: its short side at the copy's size (or the film's, if smaller). */
export const sizeFor = (
  p: Pick<Probe, "width" | "height">,
  copy: number,
): { width: number; height: number } => {
  const short = Math.min(copy, p.width, p.height);
  return p.width >= p.height
    ? { width: even((p.width * short) / p.height), height: even(short) }
    : { width: even(short), height: even((p.height * short) / p.width) };
};

/** The ffmpeg arguments that make one copy, with no metadata and faststart. */
const copyArgs = (
  input: string,
  output: string,
  size: { width: number; height: number },
  copy: (typeof FILM_COPIES)[number],
): string[] => [
  "-v",
  "error",
  "-y",
  "-i",
  input,
  "-map",
  "0:v:0",
  "-map",
  "0:a:0?",
  "-map_metadata",
  "-1",
  "-map_metadata:s:v",
  "-1",
  "-map_metadata:s:a",
  "-1",
  "-map_chapters",
  "-1",
  "-vf",
  `scale=${size.width}:${size.height}:flags=lanczos,format=yuv420p`,
  "-c:v",
  "libx264",
  "-preset",
  "medium",
  "-crf",
  String(CRF[copy]),
  "-profile:v",
  "high",
  "-c:a",
  "aac",
  "-b:a",
  AUDIO,
  "-ac",
  "2",
  "-movflags",
  "+faststart",
  // No encoder name either.
  "-fflags",
  "+bitexact",
  output,
];

/** The ffmpeg arguments that take the poster: one frame, a second in, at the 1080p copy's size. */
export const posterArgs = (
  input: string,
  output: string,
  size: { width: number; height: number },
  seconds: number,
): string[] => [
  "-v",
  "error",
  "-y",
  "-ss",
  String(Math.min(1, secondsOf(seconds) / 2)),
  "-i",
  input,
  "-frames:v",
  "1",
  "-map_metadata",
  "-1",
  "-vf",
  `scale=${size.width}:${size.height}:flags=lanczos`,
  "-q:v",
  "2",
  output,
];

/** A film's web copies, made in a scratch folder. */
export interface FilmCopies {
  /** The 1080p copy's size, which the page reserves. */
  readonly width: number;
  readonly height: number;
  readonly duration: string;
  readonly copies: readonly {
    readonly copy: (typeof FILM_COPIES)[number];
    readonly file: string;
  }[];
  readonly poster: string;
  readonly preview: string;
}

/**
 * Makes a film's copies, poster and preview.
 *
 * @param file The film.
 * @param p What ffprobe said of it.
 * @param dir A scratch folder the copies go in, which the caller deletes once they are sent.
 * @param signal Stops an encode in flight when the run is stopped.
 */
export const makeFilm = async (
  file: string,
  p: Probe,
  dir: string,
  signal?: AbortSignal,
): Promise<FilmCopies> => {
  const ffmpeg = process.env["MANAGE_FFMPEG"] ?? "ffmpeg";
  const copies = [];
  for (const copy of copiesFor(p)) {
    const out = join(dir, `${copy}p.mp4`);
    // oxlint-disable-next-line no-await-in-loop -- one encode at a time keeps the Mac usable
    await run(ffmpeg, copyArgs(file, out, sizeFor(p, copy), copy), { maxBuffer: 1 << 24, signal });
    copies.push({ copy, file: out });
  }
  const size = sizeFor(p, FILM_COPIES[0]);
  const poster = join(dir, "poster.jpg");
  await run(ffmpeg, posterArgs(file, poster, size, p.seconds), { signal });
  return {
    ...size,
    duration: durationText(p.seconds),
    copies,
    poster,
    preview: await makePreview(poster),
  };
};
