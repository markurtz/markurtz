// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The meta jobs on real files: fix, show, and a sheet out and back in.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { stringify } from "yaml";
import { fixFiles, type FixInput } from "../../../src/meta/fix.ts";
import {
  formatOf,
  fromCsv,
  makeSheet,
  planSheet,
  type SheetFormat,
} from "../../../src/meta/sheet.ts";
import { writeEdits } from "../../../src/meta/edit.ts";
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

/** Plans a sheet and writes it, as the app's preview and write do. */
const applySheet = (text: string, format: SheetFormat, base: string, job: Job = {}) =>
  withExifTool(async (tool) => writeEdits(tool, await planSheet(tool, text, format, base), job));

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
    await expect(fixFiles([d], input, { confirm: dry.confirm.slice(1) })).rejects.toThrow(
      "changed since the preview",
    );
    const real = await fixFiles([d], input, {
      backup: true,
      confirm: dry.confirm,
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
    await expect(fixFiles([join(d, "nope.jpg")], {})).rejects.toThrow(/no such file or folder/);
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

describe("sheets", { tags: ["sanity"] }, () => {
  test("a CSV sheet out, edited, and back in", async () => {
    const d = scratch();
    await picture(d, "IMG_1.jpg", {
      ...time("2024:12:24 10:05:00"),
      "XMP-xmp:Rating": 4,
      "XMP-lr:HierarchicalSubject": "What|Seal",
    });
    raw(d, "IMG_1.CR3", time("2024:12:24 10:05:00"));
    sidecar(d, "IMG_1.xmp");
    await picture(d, "IMG_2.jpg", {
      ...time("2024:12:24 10:15:00"),
      "XMP-xmp:Rating": 2,
      "XMP-xmp:Label": "Red",
    });
    pdf(d, "doc.pdf");
    const made = await makeSheet([d], { tracks: [GPX], select: "3+ stars" }, "csv", d);
    expect(made).toMatchObject({ rows: 1, items: 3 });
    expect(fromCsv(made.text)).toEqual([
      expect.objectContaining({
        file: "IMG_1.jpg",
        also: "IMG_1.CR3",
        zone: "-03:00",
        town: "Ushuaia",
        what: "Seal",
        rating: "4",
        label: "Green",
      }),
    ]);
    const rows = fromCsv((await makeSheet([d], {}, "csv", d)).text);
    expect(rows).toHaveLength(3);
    const edit: Record<string, Partial<Record<string, string>>> = {
      "IMG_1.jpg": {
        alt: 'A seal, "close up"',
        label: "-",
        who: "Mark; Ana",
        release: "Unlimited",
        taken: "2024-12-24 10:06:00-03:00",
      },
      "doc.pdf": { title: "Paper\nfor ICML", scene: "ml" },
    };
    const header = Object.keys(rows[0] ?? {});
    const csv = `\uFEFF${[
      header.join(","),
      ...rows.map((r) =>
        header
          .map((h) => {
            const v = edit[r["file"] ?? ""]?.[h] ?? r[h] ?? "";
            return /[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v;
          })
          .join(","),
      ),
    ].join("\r\n")}`;
    const dry = await applySheet(csv, "csv", d, { dryRun: true });
    expect(dry.changes).toContainEqual(
      expect.objectContaining({
        file: expect.stringMatching(/IMG_1\.CR3$/),
        field: "label",
        from: "Green",
        to: "",
      }),
    );
    expect((await applySheet(csv, "csv", d)).failed).toEqual([]);
    expect(tagsOf(join(d, "IMG_1.xmp"), "-XMP-xmp:Label", "-XMP-lr:HierarchicalSubject")).toEqual({
      SourceFile: join(d, "IMG_1.xmp"),
      "XMP-lr:HierarchicalSubject": ["Places|Antarctica", "Who|Mark", "Who|Ana", "What|Seal"],
    });
    expect(
      tagsOf(join(d, "IMG_1.jpg"), "-ExifIFD:DateTimeOriginal")["ExifIFD:DateTimeOriginal"],
    ).toBe("2024:12:24 10:06:00");
    expect(tagsOf(join(d, "doc.pdf"), "-PDF:Title")["PDF:Title"]).toBe("Paper\nfor ICML");
    expect((await applySheet(csv, "csv", d)).changes).toEqual([]);
  });

  test("a YAML sheet, and sheets that are wrong", async () => {
    const d = scratch();
    await picture(d, "a.jpg", time("2024:12:24 10:05:00"));
    expect((await makeSheet([d], { place: "Ushuaia" }, "yaml", d)).text).toContain(
      '- file: a.jpg\n  guess: "place: the center of Ushuaia, the town given"\n',
    );
    const yaml = stringify([
      {
        file: "a.jpg",
        what: ["Seal", "Penguin"],
        rating: 5,
        caption: null,
        extra: "ignored",
        taken: "2024-12-24 10:07:00+01:00",
      },
    ]);
    await applySheet(yaml, "yaml", d);
    expect(
      tagsOf(join(d, "a.jpg"), "-XMP-xmp:Rating", "-ExifIFD:OffsetTimeOriginal"),
    ).toMatchObject({
      "XMP-xmp:Rating": 5,
      "ExifIFD:OffsetTimeOriginal": "+01:00",
    });
    await applySheet(stringify([{ file: "a.jpg", what: "-" }]), "yaml", d);
    expect(tagsOf(join(d, "a.jpg"), "-XMP-lr:HierarchicalSubject")).not.toHaveProperty(
      "XMP-lr:HierarchicalSubject",
    );
    expect(formatOf("edits.CSV")).toBe("csv");
    expect(formatOf("edits.yml")).toBe("yaml");
    expect(() => formatOf("x.txt")).toThrow("a sheet is .csv, .yaml or .yml");
    await expect(makeSheet([d], { select: "lots" }, "csv", d)).rejects.toThrow(InputError);
    await expect(applySheet("file: a.jpg\n", "yaml", d)).rejects.toThrow(
      "the sheet must be a list of rows",
    );
    const bad =
      "file,taken,zone,rating,release\n,,,3,\na.jpg,soon,+99,9,maybe\n\nmissing.jpg,,,,\n";
    const error = await applySheet(bad, "csv", d).catch((e: Error) => e);
    expect(error).toBeInstanceOf(InputError);
    for (const part of [
      "row 2: no file",
      'row 3 (a.jpg): taken "soon" is not a time',
      'zone "+99" is not a zone',
      'rating "9" is not 0 to 5 stars',
      'release "maybe" is not one of unlimited, limited, not needed, none',
    ])
      expect((error as Error).message).toContain(part);
    const cleared = await applySheet("file,zone,taken\nmissing.jpg,-03:00,\na.jpg,-,-\n", "csv", d);
    expect(cleared.changes).toContainEqual(
      expect.objectContaining({ field: "zone", from: "+01:00", to: "" }),
    );
    expect((await applySheet('"unclosed', "csv", d)).changes).toEqual([]);
    expect(readFileSync(join(d, "a.jpg")).length).toBeGreaterThan(0);
  });
});
