// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A fill planned and written on real files, as the app's Fill in runs it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { type FixOptions, planFix, readFiles, writePlan } from "../../../src/meta/engine.ts";
import { gather } from "../../../src/meta/files.ts";
import { resultOf } from "../../../src/meta/fix.ts";
import { Gazetteer, NEAR_DEFAULT } from "../../../src/meta/places.ts";
import { readTrack } from "../../../src/meta/timeline.ts";
import type { Job } from "../../../src/shared/job.ts";
import { withExifTool } from "../../../src/shared/run.ts";
import { FIXTURES, pdf, picture, raw, scratch, tagsOf } from "../../helpers/media.ts";

/** Plans a fill of a folder's files, and writes it unless a dry run. */
const fixFiles = (paths: readonly string[], more: Partial<FixOptions> = {}, job: Job = {}) =>
  withExifTool(async (tool) => {
    const gazetteer = new Gazetteer(tool);
    const options: FixOptions = {
      only: new Set(["times", "places"]),
      track: { points: [], zones: [] },
      near: NEAR_DEFAULT,
      ...more,
    };
    const files = gather(paths);
    const { reads, skipped } = await readFiles(tool, files);
    const plan = await planFix(reads, options, gazetteer);
    const dryRun = job.dryRun === true;
    const { written, failed } = dryRun
      ? { written: 0, failed: [] }
      : await writePlan(tool, plan, job);
    return resultOf(plan, { files: files.length, skipped, dryRun, failed, written });
  });

const time = (t: string) => ({
  "ExifIFD:DateTimeOriginal": t,
  "ExifIFD:OffsetTimeOriginal": "-03:00",
});
const GPX = join(FIXTURES, "track.gpx");
const track = readTrack(readFileSync(GPX, "utf8"), GPX);

describe("fix", { tags: ["sanity"] }, () => {
  test("a dry run changes nothing; then it writes, and a second run changes nothing", async () => {
    const d = scratch();
    await picture(d, "a.jpg", time("2024:12:24 10:05:00"));
    await picture(d, "b.jpg", time("2024:12:24 10:15:00"));
    await picture(d, "c.jpg", time("2024:12:24 10:16:00"));
    const dry = await fixFiles([d], { track }, { dryRun: true });
    expect(dry).toMatchObject({ files: 3, items: 3, paired: 0, dryRun: true, written: 0 });
    expect(dry.changes).toContainEqual(
      expect.objectContaining({ field: "town", from: "", to: "Ushuaia" }),
    );
    expect(dry.confirm).toHaveLength(dry.changes.length);
    expect(tagsOf(join(d, "a.jpg"), "-XMP-photoshop:City")).not.toHaveProperty(
      "XMP-photoshop:City",
    );
    const real = await fixFiles([d], { track });
    expect(real.written).toBe(3);
    expect((await fixFiles([d], { track })).changes).toEqual([]);
  });

  test("names what it can't fill and the pairs it was unsure of", async () => {
    const d = scratch();
    await picture(d, "a.jpg");
    raw(d, "IMG_1.CR3", { "ExifIFD:DateTimeOriginal": "2024:01:01 10:00:00" });
    raw(d, "IMG_2.CR3", { "ExifIFD:DateTimeOriginal": "2024:01:01 10:00:00" });
    await picture(d, "renamed.jpg", { "ExifIFD:DateTimeOriginal": "2024:01:01 10:00:00" });
    pdf(d, "doc.pdf", { "PDF:Author": "Mark Kurtz" });
    const r = await fixFiles([d], {}, { dryRun: true });
    expect(r.unsure).toHaveLength(1);
    expect(r.gaps.find((g) => g.file.endsWith("a.jpg"))?.facts).toEqual([
      "taken",
      "zone",
      "place",
      "alt",
    ]);
  });
});
