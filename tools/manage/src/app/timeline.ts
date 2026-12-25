// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Location history for Settings: choosing a Google Maps Timeline export (or a GPX file) with the
 * Mac's own file picker, and what each file the local settings name holds: the dates it covers
 * and how many points, or why it can't be read. Reading a file for the first time runs as a job,
 * so Activity shows it; after that the shared cache answers at once.
 *
 * @module
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Hono } from "hono";
import { readLocal } from "./albums/local.ts";
import { tracksBeside } from "./places/track.ts";
import type { AppContext } from "./server.ts";

/** One location history file, as Settings shows it. */
export type TimelineFile = {
  readonly path: string;
  /** The file's name, without its folders. */
  readonly name: string;
} & (
  | {
      /** How many timed points it holds. */
      readonly points: number;
      /** Its first and last point's time, in ms. */
      readonly from: number;
      readonly to: number;
    }
  | {
      /** Why it can't be read. */
      readonly problem: string;
    }
);

/** The picker's script: one file, as a POSIX path. */
export const PICK_FILE_SCRIPT =
  'POSIX path of (choose file with prompt "Choose a Google Maps Timeline export or GPX file")';

/* v8 ignore start -- macOS only */
const osascript = async (script: string): Promise<string> =>
  (await promisify(execFile)("osascript", ["-e", script])).stdout;
/* v8 ignore stop */

/**
 * Asks for one file with macOS's own picker.
 *
 * @returns The file, none when the picker was cancelled or there is no picker (off macOS).
 */
export const pickFile = async (
  platform: string = process.platform,
  ask: (script: string) => Promise<string> = osascript,
): Promise<string | undefined> => {
  if (platform !== "darwin") return undefined;
  try {
    return (await ask(PICK_FILE_SCRIPT)).trim() || undefined;
  } catch {
    return undefined;
  }
};

/** A path's last part. */
const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** The location history routes, by themselves, so the page's client knows their types. */
export const timelineApiOf = (ctx: AppContext) => {
  const tracks = tracksBeside(ctx.localFile);
  /** What one file holds, or why it can't be read. */
  const about = async (path: string): Promise<TimelineFile> => {
    try {
      // A read that's done, or already under way as a job, needs no job of its own.
      const track =
        tracks.ready(path) || tracks.reading(path)
          ? await tracks.one(path)
          : await ctx.jobs.run("Loading location history", () => tracks.one(path));
      const first = track.points[0]?.at;
      const last = track.points.at(-1)?.at;
      // A file with no timed point has no first or last time to show.
      if (first === undefined || last === undefined) throw new Error("it holds no timed points");
      return { path, name: nameOf(path), points: track.points.length, from: first, to: last };
    } catch (error) {
      // The file is named beside the problem: the message needn't say its path again.
      const problem = (error as Error).message
        .replaceAll(`the location history file ${path}`, "the file")
        .replaceAll(path, "it");
      return { path, name: nameOf(path), problem };
    }
  };
  return new Hono()
    .get("/timeline", async (c) => {
      const files: TimelineFile[] = [];
      for (const path of readLocal(ctx.localFile).timeline)
        // oxlint-disable-next-line no-await-in-loop -- one at a time: each may be hundreds of MB
        files.push(await about(path));
      return c.json({ files, picker: (ctx.platform ?? process.platform) === "darwin" });
    })
    .post("/timeline/pick", async (c) => {
      const path = await (ctx.pickFile ?? (() => pickFile(ctx.platform)))();
      return c.json(path === undefined ? {} : { path });
    });
};
