// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Exact edits on real files: planned, written only as planned, and undone.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import {
  checkEdits,
  factsWith,
  planEdits,
  undoOf,
  valueOf,
  writeEdits,
} from "../../../src/meta/edit.ts";
import { overwriteFlag, writePlan } from "../../../src/meta/engine.ts";
import { noFacts } from "../../../src/meta/facts.ts";
import { InputError } from "../../../src/shared/job.ts";
import { withExifTool } from "../../../src/shared/run.ts";
import { picture, raw, scratch, sidecar, tagsOf } from "../../helpers/media.ts";

/** A file's What tags, and its capture time with its zone. */
const whatOf = (file: string) => tagsOf(file, "-XMP-lr:HierarchicalSubject");
const zoneOf = (file: string) =>
  tagsOf(file, "-ExifIFD:DateTimeOriginal", "-ExifIFD:OffsetTimeOriginal");

/** A changed field as [file name, field, from, to]. */
const rows = (r: {
  changes: readonly { file: string; field: string; from: string; to: string }[];
}) => r.changes.map((c) => [c.file.split("/").at(-1), c.field, c.from, c.to]);

describe("valueOf", { tags: ["sanity"] }, () => {
  test("reads each kind of fact as typed, and says what a bad one should be", () => {
    expect(valueOf("taken", "2024-12-24 10:00:00-03:00")).toEqual({
      value: "2024-12-24 10:00:00",
      zone: "-03:00",
    });
    expect(valueOf("zone", "+01:00")).toEqual({ value: "+01:00" });
    expect(valueOf("rating", "4")).toEqual({ value: 4 });
    expect(valueOf("lat", "-54.8")).toEqual({ value: -54.8 });
    expect(valueOf("release", "Not needed")).toEqual({ value: "not needed" });
    expect(valueOf("what", "Animals|Seal; Ice")).toEqual({ value: ["Animals|Seal", "Ice"] });
    expect(valueOf("keywords", "a;b")).toEqual({ value: ["a", "b"] });
    expect(valueOf("title", " Harbor ")).toEqual({ value: "Harbor" });
    expect(() => valueOf("taken", "soon")).toThrow("is not a time");
    // A typed time is one the calendar has, and a zone after it is a zone.
    expect(() => valueOf("taken", "2024-02-31 10:00:00")).toThrow("is not a time");
    expect(() => valueOf("taken", "2024-02-28 25:61:61")).toThrow("is not a time");
    expect(valueOf("taken", "2024-02-29 23:59:59")).toEqual({ value: "2024-02-29 23:59:59" });
    expect(() => valueOf("taken", "2024-12-24 10:00:00+15:00")).toThrow("a zone that isn't one");
    expect(() => valueOf("zone", "+99")).toThrow("is not a zone");
    expect(() => valueOf("rating", "9")).toThrow("0 to 5 stars");
    expect(() => valueOf("lat", "91")).toThrow("from -90 to 90");
    expect(() => valueOf("lon", "")).toThrow("from -180 to 180");
    expect(() => valueOf("release", "maybe")).toThrow("is not one of");
  });

  test("checks every edit before anything is read", () => {
    expect(() =>
      checkEdits([
        { files: [] },
        {
          files: ["a.jpg"],
          set: { rating: "9", nope: "x" } as never,
          clear: ["nada" as never],
          add: ["who|"],
        },
      ]),
    ).toThrow(
      new InputError(
        [
          "picture 1: no file",
          'picture 2: rating "9" is not 0 to 5 stars',
          'picture 2: no fact "nope"',
          'picture 2: no fact "nada"',
          'picture 2: "who|" is not a tag: use who|name, what|name or scene|name (levels between, such as what|animals|penguin), or a plain keyword',
        ].join("\n"),
      ),
    );
  });
});

describe("edits", { tags: ["sanity"], timeout: 60_000 }, () => {
  test("sets, clears and tags a picture's files, writes as previewed, and undoes", async () => {
    const d = scratch();
    const jpg = await picture(d, "IMG_0001.jpg", {
      "XMP-dc:Title": "Old",
      "XMP-photoshop:Headline": "Gone soon",
      "XMP-lr:HierarchicalSubject": ["What|Animals|Seal|Harbor", "What|Ice"],
    });
    const cr3 = raw(d, "IMG_0001.CR3");
    const xmp = sidecar(d, "IMG_0001.xmp");
    await withExifTool(async (tool) => {
      const edit = {
        files: [jpg, cr3],
        set: { title: "Harbor seal", taken: "2024-12-24 10:00:00-03:00" },
        clear: ["headline" as const],
        add: ["who|Pets|Rex", "snow"],
        remove: ["what|animals|seal"],
      };
      const plan = await planEdits(tool, [edit]);
      const preview = await writeEdits(tool, plan, { dryRun: true });
      expect(preview).toMatchObject({ dryRun: true, written: 0, undo: [], lightroom: [] });
      expect(rows(preview)).toContainEqual(["IMG_0001.jpg", "title", "Old", "Harbor seal"]);
      expect(rows(preview)).toContainEqual(["IMG_0001.jpg", "headline", "Gone soon", ""]);
      expect(rows(preview)).toContainEqual(["IMG_0001.jpg", "zone", "", "-03:00"]);
      expect(rows(preview)).toContainEqual([
        "IMG_0001.jpg",
        "what",
        "Animals|Seal|Harbor; Ice",
        "Ice",
      ]);
      expect(rows(preview)).toContainEqual(["IMG_0001.jpg", "who", "", "Pets|Rex"]);
      expect(rows(preview)).toContainEqual(["IMG_0001.jpg", "keywords", "", "snow"]);
      // The RAW's sidecar gets the same facts.
      expect(
        rows(preview)
          .filter((r) => r[0] === "IMG_0001.CR3")
          .map((r) => r[1]),
      ).toContain("title");

      const done = await writeEdits(tool, plan);
      expect(done).toMatchObject({ written: 2, failed: [], lightroom: [d] });
      expect(tagsOf(jpg, "-XMP-dc:Title")["XMP-dc:Title"]).toBe("Harbor seal");
      expect(tagsOf(xmp, "-XMP-dc:Title")["XMP-dc:Title"]).toBe("Harbor seal");
      expect(tagsOf(jpg, "-XMP-photoshop:Headline")).not.toHaveProperty("XMP-photoshop:Headline");
      expect(done.undo.map((u) => u.files)).toEqual([[jpg], [cr3]]);
      expect(done.undo[0]).toMatchObject({
        set: { title: "Old", headline: "Gone soon", what: "Animals|Seal|Harbor; Ice" },
        clear: expect.arrayContaining(["taken", "zone", "who", "keywords"]),
      });

      // Written once, the same plan is refused: its files changed since.
      await expect(writeEdits(tool, plan)).rejects.toThrow(
        `changed since the preview, so nothing was written: ${jpg}`,
      );

      const back = await writeEdits(tool, await planEdits(tool, done.undo));
      expect(back.failed).toEqual([]);
      expect(tagsOf(jpg, "-XMP-dc:Title")["XMP-dc:Title"]).toBe("Old");
      expect(tagsOf(jpg, "-XMP-photoshop:Headline")["XMP-photoshop:Headline"]).toBe("Gone soon");
      expect(
        rows(await writeEdits(tool, await planEdits(tool, done.undo), { dryRun: true })),
      ).toEqual([]);
    });
  });

  test("a RAW is never touched: its edits go to a sidecar beside it, made when it has none, and undo", async () => {
    const d = scratch();
    const cr3 = raw(d, "IMG_0002.CR3");
    const bytes = readFileSync(cr3);
    const xmp = join(d, "IMG_0002.xmp");
    await withExifTool(async (tool) => {
      const edit = {
        files: [cr3],
        set: {
          title: "Gentoo",
          taken: "2024-12-24 10:00:00-03:00",
          lat: "-54.8",
          lon: "-68.3",
          town: "Ushuaia",
        },
        add: ["what|Animals|Penguin"],
      };
      const plan = await planEdits(tool, [edit]);
      expect(plan.plan.writes).toMatchObject([{ file: cr3, raw: true, sidecar: { file: xmp } }]);
      expect(existsSync(xmp)).toBe(false);
      const done = await writeEdits(tool, plan);
      expect(done).toMatchObject({ written: 1, failed: [] });
      // The RAW is byte for byte as it was; the sidecar holds every fact.
      expect(readFileSync(cr3).equals(bytes)).toBe(true);
      expect(
        tagsOf(xmp, "-XMP-dc:Title", "-XMP-photoshop:City", "-XMP-exif:DateTimeOriginal"),
      ).toMatchObject({
        "XMP-dc:Title": "Gentoo",
        "XMP-photoshop:City": "Ushuaia",
        "XMP-exif:DateTimeOriginal": "2024:12:24 10:00:00-03:00",
      });
      // Read again, the RAW shows them, its place too: nothing is left to write.
      expect(rows(await writeEdits(tool, await planEdits(tool, [edit]), { dryRun: true }))).toEqual(
        [],
      );
      // Undo covers the sidecar: the facts go out of it, and the RAW is still untouched.
      expect(done.undo.map((u) => u.files)).toEqual([[cr3]]);
      const back = await writeEdits(tool, await planEdits(tool, done.undo));
      expect(back.failed).toEqual([]);
      expect(tagsOf(xmp, "-XMP-dc:Title", "-XMP-photoshop:City")).not.toHaveProperty(
        "XMP-dc:Title",
      );
      expect(readFileSync(cr3).equals(bytes)).toBe(true);
    });
  });

  test("a RAW's sidecar that can't be written is named, and the RAW is never opened; a Mac writes in place", async () => {
    const d = scratch();
    const cr3 = raw(d, "IMG_0003.CR3");
    const xmp = sidecar(d, "IMG_0003.xmp");
    const bytes = readFileSync(cr3);
    expect(overwriteFlag("darwin")).toBe("-overwrite_original_in_place");
    expect(overwriteFlag("linux")).toBe("-overwrite_original");
    await withExifTool(async (tool) => {
      const plan = await planEdits(tool, [{ files: [cr3], set: { title: "Gentoo" } }]);
      const run = tool.run.bind(tool);
      const ran: string[][] = [];
      const said = vi.spyOn(tool, "run").mockImplementation(async (args: readonly string[]) => {
        ran.push([...args]);
        return args.at(-1) === xmp ? { out: "", err: "Error: Can't write the sidecar" } : run(args);
      });
      const done = await writePlan(tool, plan.plan, {}, undefined, { platform: "darwin" });
      said.mockRestore();
      expect(done).toMatchObject({
        written: 0,
        done: [],
        failed: [{ file: xmp, error: "Can't write the sidecar" }],
      });
      // Only the sidecar was tried, in place; the RAW is byte for byte as it was.
      expect(ran.map((a) => [a[0], a.at(-1)])).toEqual([["-overwrite_original_in_place", xmp]]);
      expect(readFileSync(cr3).equals(bytes)).toBe(true);
    });
  });

  test("a RAW with nothing to put beside it is left alone, and named", async () => {
    const d = scratch();
    const cr3 = raw(d, "IMG_0004.CR3");
    await withExifTool(async (tool) => {
      const ran = vi.spyOn(tool, "run");
      const write = { file: cr3, args: ["-Title=Gentoo"], raw: true } as const;
      const done = await writePlan(tool, { writes: [write] } as never, {});
      expect(done).toMatchObject({
        written: 0,
        done: [],
        failed: [{ file: cr3, error: "its edits can't go in a file beside it" }],
      });
      expect(ran).not.toHaveBeenCalled();
      ran.mockRestore();
    });
  });

  // Only a Mac has Finder's creation date and tags to lose: run there (mise run test on the Mac).
  test.skipIf(process.platform !== "darwin")(
    "on a Mac, a write keeps the file's creation date and its Finder tags",
    async () => {
      const d = scratch();
      const a = await picture(d, "a.jpg");
      execFileSync("xattr", ["-w", "com.apple.metadata:_kMDItemUserTags", "Red", a]);
      const born = statSync(a).birthtimeMs;
      // A file made anew a moment later would be born later.
      await new Promise((r) => setTimeout(r, 1100));
      await withExifTool(async (tool) => {
        const done = await writeEdits(
          tool,
          await planEdits(tool, [{ files: [a], set: { alt: "A" } }]),
        );
        expect(done.failed).toEqual([]);
      });
      expect(statSync(a).birthtimeMs).toBe(born);
      expect(execFileSync("xattr", [a], { encoding: "utf8" })).toContain(
        "com.apple.metadata:_kMDItemUserTags",
      );
    },
  );

  test("a fact set to nothing is cleared, a tag group whole", async () => {
    const d = scratch();
    const jpg = await picture(d, "IMG_0002.jpg", {
      "XMP-dc:Title": "Old",
      "XMP-lr:HierarchicalSubject": ["Who|Ana", "What|Ice"],
    });
    await withExifTool(async (tool) => {
      const plan = await planEdits(tool, [{ files: [jpg], set: { who: "", title: " " } }]);
      const preview = await writeEdits(tool, plan, { dryRun: true });
      expect(rows(preview)).toContainEqual(["IMG_0002.jpg", "who", "Ana", ""]);
      expect(rows(preview)).toContainEqual(["IMG_0002.jpg", "title", "Old", ""]);
      expect((await writeEdits(tool, plan)).failed).toEqual([]);
      expect(tagsOf(jpg, "-XMP-dc:Title")).not.toHaveProperty("XMP-dc:Title");
      expect(tagsOf(jpg, "-XMP-lr:HierarchicalSubject")["XMP-lr:HierarchicalSubject"]).toBe(
        "What|Ice",
      );
    });
  });

  test("takes off a group's last tag, and writes each picture's own facts only", async () => {
    const d = scratch();
    const a = await picture(d, "a.jpg", { "XMP-lr:HierarchicalSubject": ["What|Ice"] });
    // A pair whose files disagree on a fact nobody is editing.
    const b = await picture(d, "b.jpg", { "XMP-dc:Title": "From the export" });
    const braw = raw(d, "b.CR3");
    sidecar(d, "b.xmp", { "XMP-dc:Title": "From Lightroom" });
    await withExifTool(async (tool) => {
      const plan = await planEdits(tool, [
        { files: [a], remove: ["what|ice"], set: { title: "Ice" } },
        { files: [b, braw], set: { rating: "3" } },
      ]);
      expect(rows(plan.plan)).toContainEqual(["a.jpg", "what", "Ice", ""]);
      // b's edit is its rating: a's title change doesn't write b's titles over each other.
      expect(
        rows(plan.plan)
          .filter((r) => r[0] !== "a.jpg")
          .map((r) => r[1]),
      ).not.toContain("title");
      await writeEdits(tool, plan);
      expect(tagsOf(a, "-XMP-lr:HierarchicalSubject")).not.toHaveProperty(
        "XMP-lr:HierarchicalSubject",
      );
      expect(tagsOf(b, "-XMP-dc:Title")["XMP-dc:Title"]).toBe("From the export");
    });
  });

  test("a shift then a zone on the same picture both land, every capture time moved together", async () => {
    const d = scratch();
    const a = await picture(d, "GOPR0107.jpg", {
      "ExifIFD:DateTimeOriginal": "2025:01:13 06:01:00",
      "ExifIFD:CreateDate": "2025:01:13 06:01:00",
      "XMP-xmp:CreateDate": "2025:01:13 06:01:00",
    });
    const times = () =>
      tagsOf(
        a,
        "-ExifIFD:DateTimeOriginal",
        "-ExifIFD:CreateDate",
        "-ExifIFD:OffsetTimeOriginal",
        "-ExifIFD:OffsetTimeDigitized",
        "-XMP-xmp:CreateDate",
      );
    await withExifTool(async (tool) => {
      const plan = await planEdits(tool, [
        { files: [a], set: { taken: "2025-01-13 09:01:00" } },
        { files: [a], set: { zone: "-03:00" } },
      ]);
      // Two edits of one picture are one write of its file, undone by one edit.
      expect(plan.plan.writes.map((w) => w.file)).toEqual([a]);
      const done = await writeEdits(tool, plan);
      expect(done.undo).toHaveLength(1);
      expect(times()).toMatchObject({
        "ExifIFD:DateTimeOriginal": "2025:01:13 09:01:00",
        "ExifIFD:CreateDate": "2025:01:13 09:01:00",
        "ExifIFD:OffsetTimeOriginal": "-03:00",
        "ExifIFD:OffsetTimeDigitized": "-03:00",
        "XMP-xmp:CreateDate": "2025:01:13 09:01:00-03:00",
      });
      // Undo puts every one of them back.
      await writeEdits(tool, await planEdits(tool, done.undo, undefined, { naming: false }));
      expect(times()).toMatchObject({
        "ExifIFD:DateTimeOriginal": "2025:01:13 06:01:00",
        "ExifIFD:CreateDate": "2025:01:13 06:01:00",
      });
      expect(times()).not.toHaveProperty("ExifIFD:OffsetTimeOriginal");
    });
  });

  test("an edit of one picture builds on an earlier edit of it with others", async () => {
    const d = scratch();
    const stamp = { "ExifIFD:DateTimeOriginal": "2025:01:13 06:01:00" };
    const a = await picture(d, "a.jpg", { ...stamp, "XMP-lr:HierarchicalSubject": "What|Ice" });
    const b = await picture(d, "b.jpg", { ...stamp, "XMP-lr:HierarchicalSubject": "What|Ice" });
    await withExifTool(async (tool) => {
      const plan = await planEdits(tool, [
        { files: [a, b], add: ["what|penguin"] },
        { files: [a], add: ["what|seal"] },
        { files: [a, b], set: { zone: "-03:00" } },
        { files: [a], set: { taken: "2025-01-13 09:01:00" } },
      ]);
      // Each file is in one plan, written once and undone by one edit.
      expect(plan.plan.writes.map((w) => w.file).toSorted()).toEqual([a, b]);
      const done = await writeEdits(tool, plan);
      expect(done.undo).toHaveLength(2);
      expect(whatOf(a)["XMP-lr:HierarchicalSubject"]).toEqual([
        "What|Ice",
        "What|penguin",
        "What|seal",
      ]);
      expect(whatOf(b)["XMP-lr:HierarchicalSubject"]).toEqual(["What|Ice", "What|penguin"]);
      expect(zoneOf(a)).toMatchObject({
        "ExifIFD:DateTimeOriginal": "2025:01:13 09:01:00",
        "ExifIFD:OffsetTimeOriginal": "-03:00",
      });
      expect(zoneOf(b)).toMatchObject({
        "ExifIFD:DateTimeOriginal": "2025:01:13 06:01:00",
        "ExifIFD:OffsetTimeOriginal": "-03:00",
      });
      expect(done.failed).toEqual([]);
    });
  });

  test("an edit of several pictures is laid over each picture's own facts", async () => {
    const d = scratch();
    const group = "XMP-lr:HierarchicalSubject";
    const a = await picture(d, "a.jpg", {
      [group]: ["What|Ice", "What|Seal"],
      "XMP-dc:Title": "A",
    });
    const b = await picture(d, "b.jpg", {
      [group]: ["What|Rock", "What|Seal"],
      "XMP-dc:Title": "B",
    });
    const c = await picture(d, "c.jpg");
    const tags = (file: string) => [whatOf(file)[group] ?? []].flat();
    await withExifTool(async (tool) => {
      const added = await planEdits(tool, [{ files: [a, b, c], add: ["what|penguin"] }]);
      expect(added.plan.writes).toHaveLength(3);
      await writeEdits(tool, added);
      expect(tags(a)).toEqual(["What|Ice", "What|Seal", "What|penguin"]);
      expect(tags(b)).toEqual(["What|Rock", "What|Seal", "What|penguin"]);
      expect(tags(c)).toEqual(["What|penguin"]);
      // A tag taken off them all leaves each the rest of its own.
      await writeEdits(tool, await planEdits(tool, [{ files: [a, b, c], remove: ["what|seal"] }]));
      expect(tags(a)).toEqual(["What|Ice", "What|penguin"]);
      expect(tags(b)).toEqual(["What|Rock", "What|penguin"]);
      expect(tags(c)).toEqual(["What|penguin"]);
      // A fact set on them all, beside one they differ on: the title of each stays its own.
      const rated = await planEdits(tool, [{ files: [a, b, c], set: { rating: "4" } }]);
      expect(rows(rated.plan).map((r) => r[1])).toEqual(["rating", "rating", "rating"]);
      await writeEdits(tool, rated);
      expect(tagsOf(a, "-XMP-dc:Title")["XMP-dc:Title"]).toBe("A");
      expect(tagsOf(b, "-XMP-dc:Title")["XMP-dc:Title"]).toBe("B");
      expect(tagsOf(c, "-XMP-dc:Title")).not.toHaveProperty("XMP-dc:Title");
    });
  });

  test("a pair edited after its export was edited alone takes the edit file by file", async () => {
    const d = scratch();
    const jpg = await picture(d, "b.jpg", { "XMP-dc:Title": "From the export" });
    const cr3 = raw(d, "b.CR3");
    const side = sidecar(d, "b.xmp", { "XMP-dc:Title": "From Lightroom" });
    await withExifTool(async (tool) => {
      const plan = await planEdits(tool, [
        { files: [jpg], set: { title: "Harbor" } },
        { files: [jpg, cr3], set: { rating: "3" } },
      ]);
      await writeEdits(tool, plan);
      expect(tagsOf(jpg, "-XMP-dc:Title", "-XMP-xmp:Rating")).toMatchObject({
        "XMP-dc:Title": "Harbor",
        "XMP-xmp:Rating": 3,
      });
      // The RAW's sidecar takes the rating, and keeps the title it had.
      expect(tagsOf(side, "-XMP-dc:Title", "-XMP-xmp:Rating")).toMatchObject({
        "XMP-dc:Title": "From Lightroom",
        "XMP-xmp:Rating": 3,
      });
    });
  });

  test("an edit of two pictures after an edit of one keeps the first", async () => {
    const d = scratch();
    const a = await picture(d, "a.jpg", { "XMP-dc:Title": "Harbor" });
    const b = await picture(d, "b.jpg", { "XMP-dc:Title": "Harbor" });
    await withExifTool(async (tool) => {
      const plan = await planEdits(tool, [
        { files: [a], add: ["what|seal"] },
        { files: [a, b], set: { rating: "4" } },
      ]);
      expect(plan.plan.writes.map((w) => w.file).toSorted()).toEqual([a, b]);
      await writeEdits(tool, plan);
      expect(tagsOf(a, "-XMP-lr:HierarchicalSubject", "-XMP-xmp:Rating")).toMatchObject({
        "XMP-lr:HierarchicalSubject": "What|seal",
        "XMP-xmp:Rating": 4,
      });
      // The second picture takes the rating alone, never the first one's tag.
      const got = tagsOf(b, "-XMP-lr:HierarchicalSubject", "-XMP-xmp:Rating");
      expect(got["XMP-xmp:Rating"]).toBe(4);
      expect(got).not.toHaveProperty("XMP-lr:HierarchicalSubject");
    });
  });

  test("a time typed to the second lands on a file that has hundredths, and undo puts them back", async () => {
    const d = scratch();
    const a = await picture(d, "IMG_0001.jpg", {
      "ExifIFD:DateTimeOriginal": "2024:12:24 10:00:00",
      "ExifIFD:SubSecTimeOriginal": "25",
      "ExifIFD:CreateDate": "2024:12:24 10:00:00",
      "ExifIFD:SubSecTimeDigitized": "25",
    });
    const subs = () => tagsOf(a, "-ExifIFD:SubSecTimeOriginal", "-ExifIFD:SubSecTimeDigitized");
    await withExifTool(async (tool) => {
      const plan = await planEdits(tool, [{ files: [a], set: { taken: "2024-12-24 11:00:00" } }]);
      const done = await writeEdits(tool, plan);
      expect(done.failed).toEqual([]);
      expect(subs()).not.toHaveProperty("ExifIFD:SubSecTimeOriginal");
      expect(subs()).not.toHaveProperty("ExifIFD:SubSecTimeDigitized");
      // Read again, nothing is left to change: the same edit plans no write.
      const again = await planEdits(tool, [{ files: [a], set: { taken: "2024-12-24 11:00:00" } }]);
      expect(rows(again.plan)).toEqual([]);
      await writeEdits(tool, await planEdits(tool, done.undo, undefined, { naming: false }));
      expect(subs()).toMatchObject({
        "ExifIFD:SubSecTimeOriginal": 25,
        "ExifIFD:SubSecTimeDigitized": 25,
      });
    });
  });

  test("a place that didn't land is read back and named: its point and its named spot too", async () => {
    const d = scratch();
    const a = await picture(d, "a.jpg");
    await withExifTool(async (tool) => {
      const set = { lat: "-54.8", lon: "-68.3", location: "The pier" };
      const plan = await planEdits(tool, [{ files: [a], set }], undefined, { naming: false });
      const run = tool.run.bind(tool);
      const said = vi
        .spyOn(tool, "run")
        .mockImplementation(async (args: readonly string[]) =>
          args.some((arg) => arg.startsWith("-overwrite_original"))
            ? { out: "    1 image files updated\n", err: "" }
            : run(args),
        );
      const missed = await writeEdits(tool, plan);
      said.mockRestore();
      expect(missed.failed.map((f) => f.error.split(" didn't land")[0]).toSorted()).toEqual([
        "lat",
        "location",
        "lon",
      ]);
      // Written for real, the point reads back as written, to the file's own precision.
      const real = await planEdits(tool, [{ files: [a], set }], undefined, { naming: false });
      expect((await writeEdits(tool, real)).failed).toEqual([]);
    });
  });

  test("a write that says it worked but didn't land is read back and named", async () => {
    const d = scratch();
    const a = await picture(d, "a.jpg", { "ExifIFD:DateTimeOriginal": "2025:01:13 06:01:00" });
    await withExifTool(async (tool) => {
      const plan = await planEdits(tool, [{ files: [a], set: { taken: "2025-01-13 09:01:00" } }]);
      const run = tool.run.bind(tool);
      // exiftool answers that it wrote the file, and wrote nothing.
      const said = vi
        .spyOn(tool, "run")
        .mockImplementation(async (args: readonly string[]) =>
          args.some((arg) => arg.startsWith("-overwrite_original"))
            ? { out: "    1 image files updated\n", err: "" }
            : run(args),
        );
      const done = await writeEdits(tool, plan);
      said.mockRestore();
      expect(done.failed).toEqual([
        {
          file: a,
          error:
            'taken didn\'t land: the file reads "2025-01-13 06:01:00", not "2025-01-13 09:01:00"',
        },
      ]);
    });
  });

  test("a file gone or failing is named, and left out of the undo", async () => {
    const d = scratch();
    const a = await picture(d, "a.jpg");
    const b = await picture(d, "b.jpg");
    await withExifTool(async (tool) => {
      const plan = await planEdits(tool, [
        { files: [a], set: { alt: "A" } },
        { files: [b], set: { alt: "B" } },
        { files: [join(d, "gone.jpg")], set: { alt: "C" } },
      ]);
      expect(plan.files).toBe(3);
      expect(plan.plan.planned).toHaveLength(2);
      writeFileSync(b, "not a jpeg");
      utimesSync(b, new Date(0), new Date(0));
      const stamp = plan.stamps.get(b);
      // Put back the time the plan saw, so only the write fails.
      utimesSync(b, new Date(stamp?.mtimeMs ?? 0), new Date(stamp?.mtimeMs ?? 0));
      const done = await writeEdits(tool, { ...plan, stamps: new Map([[a, plan.stamps.get(a)!]]) });
      expect(done.failed.map((f) => f.file)).toEqual([b]);
      expect(done.undo.map((u) => u.files)).toEqual([[a]]);
      expect(undoOf({ ...plan.plan, writes: [] })).toEqual([]);
    });
  });
});

describe("facts with the edits waiting for them", { tags: ["smoke"] }, () => {
  test("each edit naming one of the files laid over them in order; others left alone", () => {
    const was = {
      ...noFacts(),
      alt: "Ice",
      caption: "On deck",
      who: ["People|Ana"],
      what: ["birds|albatross"],
    };
    const now = factsWith(
      was,
      ["/f/a.jpg", "/f/a.CR3"],
      [
        { files: ["/f/a.CR3"], set: { alt: "Pack ice", taken: "2024-12-24 10:00:00 -03:00" } },
        { files: ["/f/b.jpg"], set: { alt: "Not mine" } },
        {
          files: ["/f/a.jpg"],
          clear: ["caption"],
          remove: ["who|People"],
          add: ["scene|Glacier", "kayak"],
        },
        { files: ["/f/a.jpg"], set: { alt: "Pack ice, again" } },
      ],
    );
    expect(now).toMatchObject({
      alt: "Pack ice, again",
      taken: "2024-12-24 10:00:00",
      zone: "-03:00",
      who: [],
      what: ["birds|albatross"],
      scene: ["Glacier"],
      keywords: ["kayak"],
    });
    expect(now).not.toHaveProperty("caption");
    // The facts read are left as they were; none that names no file of it gives them back.
    expect(was.caption).toBe("On deck");
    expect(was.who).toEqual(["People|Ana"]);
    expect(factsWith(was, ["/f/c.jpg"], [{ files: ["/f/a.jpg"], set: { alt: "x" } }])).toBe(was);
  });

  test("an edit with a value the files can't take is refused, as its write would be", () => {
    expect(() =>
      factsWith(noFacts(), ["/f/a.jpg"], [{ files: ["/f/a.jpg"], set: { rating: "9" } }]),
    ).toThrow(InputError);
  });
});
