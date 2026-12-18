// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The meta jobs on real files: a fix planned and written, and show.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { planFix, readFiles, writePlan } from "../../../src/meta/engine.ts";
import { gather } from "../../../src/meta/files.ts";
import { fixOptions, type FixInput, resultOf } from "../../../src/meta/fix.ts";
import { Gazetteer } from "../../../src/meta/places.ts";
import type { Job } from "../../../src/shared/job.ts";
import { withExifTool } from "../../../src/shared/run.ts";
import { showFiles } from "../../../src/meta/show.ts";
import { InputError } from "../../../src/shared/job.ts";
import {
  FIXTURES,
  pdf,
  picture,
  raw,
  scratch,
  sidecar,
  tagsOf,
  video,
} from "../../helpers/media.ts";

/** Plans a fix of a folder's files, as filling places does, and writes it unless a dry run. */
const fixFiles = (
  paths: readonly string[],
  input: FixInput,
  job: Job & { backup?: boolean } = {},
) =>
  withExifTool(async (tool) => {
    const gazetteer = new Gazetteer(tool);
    const options = await fixOptions(input, gazetteer);
    const files = gather(paths);
    const { reads, skipped } = await readFiles(tool, files);
    const plan = await planFix(reads, options, gazetteer);
    const dryRun = job.dryRun === true;
    const { written, failed } = dryRun
      ? { written: 0, failed: [] }
      : await writePlan(tool, plan, job.backup === true, job);
    return resultOf(plan, { files: files.length, skipped, dryRun, failed, written });
  });

const time = (t: string) => ({
  "ExifIFD:DateTimeOriginal": t,
  "ExifIFD:OffsetTimeOriginal": "-03:00",
});
const GPX = join(FIXTURES, "track.gpx");

describe("fix", { tags: ["sanity"] }, () => {
  test("a dry run changes nothing; then it writes, and a second run changes nothing", async () => {
    const d = scratch();
    await picture(d, "a.jpg", time("2024:12:24 10:05:00"));
    await picture(d, "b.jpg", time("2024:12:24 10:15:00"));
    await picture(d, "c.jpg", time("2024:12:24 10:16:00"));
    const input = { tracks: [GPX], alt: "Harbor" };
    const dry = await fixFiles([d], input, { dryRun: true });
    expect(dry).toMatchObject({ files: 3, items: 3, paired: 0, dryRun: true, written: 0 });
    expect(dry.changes).toContainEqual(
      expect.objectContaining({ field: "alt", from: "", to: "Harbor" }),
    );
    expect(tagsOf(join(d, "a.jpg"), "-XMP-iptcCore:AltTextAccessibility")).not.toHaveProperty(
      "XMP-iptcCore:AltTextAccessibility",
    );
    const progress: number[] = [];
    const real = await fixFiles([d], input, {
      backup: true,
      progress: (n) => progress.push(n),
    });
    expect(real.written).toBe(3);
    expect(progress).toEqual([1, 2, 3]);
    expect((await fixFiles([d], {})).changes).toEqual([]);
  });

  test("names what it can't fill, what's wrong, the pairs it was unsure of, and failures", async () => {
    const d = scratch();
    await picture(d, "a.jpg");
    raw(d, "IMG_1.CR3", { "ExifIFD:DateTimeOriginal": "2024:01:01 10:00:00" });
    raw(d, "IMG_2.CR3", { "ExifIFD:DateTimeOriginal": "2024:01:01 10:00:00" });
    await picture(d, "renamed.jpg", { "ExifIFD:DateTimeOriginal": "2024:01:01 10:00:00" });
    pdf(d, "doc.pdf", { "PDF:Author": "Mark Kurtz" });
    const r = await fixFiles([d], {}, { dryRun: true });
    expect(r.problems.map((p) => p.problem).join()).toContain("is a RAW file with no export");
    expect(r.unsure).toHaveLength(1);
    expect(r.gaps.find((g) => g.file.endsWith("a.jpg"))?.facts).toEqual([
      "taken",
      "zone",
      "place",
      "alt",
    ]);
    const broken = join(d, "broken.jpg");
    writeFileSync(broken, "not a jpeg at all");
    const failed = await fixFiles([broken], { alt: "x" });
    expect(failed.failed).toHaveLength(1);
  });

  test("checks what it is asked", async () => {
    const d = scratch();
    await picture(d, "a.jpg");
    const cases: [FixInput, string][] = [
      [
        { only: ["times", "colors" as "times"] },
        'are times, places, tags, words, format, not "colors"',
      ],
      [{ shift: "later" }, "a shift is a time"],
      [{ zone: "Mars/Base" }, "a zone is -03:00"],
      [
        { release: "maybe" as "none" },
        'a model release is unlimited, limited, not needed, none, not "maybe"',
      ],
      [{ near: { ms: 0 } }, "must each be above 0"],
      [{ tracks: [join(d, "none.gpx")] }, "can't read the track"],
      [{ tracks: [join(d, "a.jpg")] }, "is neither GPX nor"],
      [{ tags: ["places|x"] }, "is not a tag"],
      [{ place: "Nowhereville" }, 'no town named "Nowhereville"'],
    ];
    for (const [input, message] of cases)
      // oxlint-disable-next-line no-await-in-loop -- one exiftool each, in turn
      await expect(fixFiles([d], input, { dryRun: true })).rejects.toThrow(
        expect.objectContaining({
          constructor: InputError,
          message: expect.stringContaining(message),
        }),
      );
    const ok = await fixFiles(
      [d],
      {
        zone: "America/Argentina/Ushuaia",
        near: { ms: 3_600_000, meters: 1000 },
        shift: "+1m",
        place: "Ushuaia",
        tags: ["what|Penguin"],
        release: "not needed",
        headline: "Penguin",
        only: ["places", "tags", "words"],
      },
      { dryRun: true },
    );
    const to = Object.fromEntries(ok.changes.map((c) => [c.field, c.to]));
    expect(to).toMatchObject({
      what: "Penguin",
      release: "not needed",
      headline: "Penguin",
      town: "Ushuaia",
    });
    expect(ok.guesses[0]?.reason).toBe("the center of Ushuaia, the town given");
  });
});

describe("show", { tags: ["sanity"] }, () => {
  test("every fact with where it came from, its pairs and sidecar", async () => {
    const d = scratch();
    const cr3 = raw(d, "IMG_1.CR3", {
      "IFD0:Make": "Canon",
      "IFD0:Model": "EOS R8",
      "ExifIFD:SerialNumber": "1",
      "ExifIFD:LensModel": "RF",
    });
    sidecar(d, "IMG_1.xmp", { "XMP-dc:Title": "Two\nlines" });
    await picture(d, "IMG_1.jpg", { "IFD0:Make": "Canon", "IFD0:Model": "Canon EOS R8" });
    const mov = video(d, "clip.mov", { "QuickTime:CreateDate": "2024:12:24 13:00:00" });
    const shown = await showFiles([cr3, join(d, "IMG_1.jpg"), mov, join(d, "IMG_1.xmp")]);
    expect(shown.files[0]).toMatchObject({
      kind: "raw",
      camera: "Canon EOS R8",
      serial: "1",
      facts: {
        title: { value: "Two\nlines", from: "sidecar XMP-dc:Title" },
        label: { value: "Green", from: "sidecar XMP-xmp:Label" },
      },
    });
    expect(shown.files[1]).toMatchObject({ camera: "Canon EOS R8" });
    expect(shown.files[2]).toMatchObject({ utc: "2024-12-24 13:00:00" });
    expect(shown.skipped).toEqual([expect.stringMatching(/IMG_1\.xmp$/)]);
  });
});
