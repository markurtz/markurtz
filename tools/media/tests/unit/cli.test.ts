// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The media command in memory: help, routing, exit codes, and each meta command's run.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { stringify } from "yaml";
import { main } from "../../src/cli.ts";
import { fromCsv } from "../../src/meta/sheet.ts";
import { FIXTURES, pdf, picture, raw, scratch, sidecar, tagsOf, video } from "../helpers/media.ts";
import { sink } from "./shared/output.test.ts";

/** Runs the command and keeps what it printed. */
const run = async (...args: string[]) => {
  const out = sink();
  const err = sink();
  const code = await main(args, out, err);
  return { code, out: out.text, err: err.text };
};

const time = (t: string) => ({
  "ExifIFD:DateTimeOriginal": t,
  "ExifIFD:OffsetTimeOriginal": "-03:00",
});
const GPX = join(FIXTURES, "track.gpx");

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("media", { tags: ["smoke"] }, () => {
  test("help for the tool, a group and a command", async () => {
    const helps = await Promise.all([[], ["--help"], ["help"]].map((args) => run(...args)));
    for (const r of helps) {
      expect(r.code).toBe(0);
      expect(r.out).toContain("media <group> <command> <what> [flags]");
    }
    expect((await run("meta")).out).toContain("  fix    Fix the facts inside files");
    expect((await run("meta", "-h")).out).toContain("Commands:");
    expect((await run("meta", "fix", "--help")).out).toContain("--track <gpx>");
  });

  test("unknown groups, commands and flags are usage errors (exit 2)", async () => {
    expect(await run("nope")).toMatchObject({
      code: 2,
      err: expect.stringContaining('no group "nope"'),
    });
    expect(await run("meta", "nope")).toMatchObject({
      code: 2,
      err: expect.stringContaining("its commands are fix, show, sheet, apply"),
    });
    expect(await run("meta", "fix", "--nope")).toMatchObject({
      code: 2,
      err: expect.stringContaining("See `media meta fix --help`"),
    });
    expect((await run("meta", "fix")).code).toBe(2);
  });

  test("a failure that isn't the typist's is exit 1", async () => {
    vi.stubEnv("MEDIA_EXIFTOOL", "/no/such/exiftool");
    const d = scratch();
    await picture(d, "a.jpg");
    const r = await run("meta", "fix", d);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/^media: exiftool/);
  });
});

describe("meta fix", { tags: ["sanity"] }, () => {
  test("fixes a folder, prints a summary, lists, and a second run changes nothing", async () => {
    const d = scratch();
    await picture(d, "a.jpg", time("2024:12:24 10:05:00"));
    await picture(d, "b.jpg", time("2024:12:24 10:15:00"));
    await picture(d, "c.jpg", time("2024:12:24 10:16:00"));
    const dry = await run(
      "meta",
      "fix",
      d,
      "--track",
      GPX,
      "--dry-run",
      "--alt",
      "Harbor",
      "--list",
      "guesses",
    );
    expect(dry.code).toBe(0);
    expect(dry.out).toContain("media meta fix: 3 files, 3 items (0 paired)");
    expect(dry.out).toContain("written   nothing (dry run)");
    expect(dry.out).toContain("Changes:\n");
    expect(dry.out).toContain('a.jpg  alt: "" -> "Harbor"');
    expect(dry.out).toContain("Guesses:\n  none");
    expect(tagsOf(join(d, "a.jpg"), "-XMP-iptcCore:AltTextAccessibility")).not.toHaveProperty(
      "XMP-iptcCore:AltTextAccessibility",
    );

    const real = await run("meta", "fix", d, "--track", GPX, "--alt", "Harbor", "--backup");
    expect(real.out).toContain("written   3 files");
    expect(real.out).not.toContain("Changes:");
    const again = await run("meta", "fix", d, "--quiet", "--list", "changes");
    expect(again.out).toContain("changes   0 in 0 files");
    expect(again.out).not.toContain("Changes:");
    const json = JSON.parse((await run("meta", "fix", d, "--json")).out) as Record<string, unknown>;
    expect(json).toMatchObject({ files: 3, items: 3, written: 0, changes: [], skipped: [] });
  });

  test("names what it can't fill, what's wrong, and the pairs it was unsure of", async () => {
    const d = scratch();
    await picture(d, "a.jpg");
    raw(d, "IMG_1.CR3", { "ExifIFD:DateTimeOriginal": "2024:01:01 10:00:00" });
    raw(d, "IMG_2.CR3", { "ExifIFD:DateTimeOriginal": "2024:01:01 10:00:00" });
    await picture(d, "renamed.jpg", { "ExifIFD:DateTimeOriginal": "2024:01:01 10:00:00" });
    pdf(d, "doc.pdf", { "PDF:Author": "Mark Kurtz" });
    const r = await run("meta", "fix", d, "--dry-run");
    expect(r.out).toContain("Problems:\n");
    expect(r.out).toContain("IMG_1.CR3 is a RAW file with no export");
    expect(r.out).toContain("Unsure pairs:\n");
    expect(r.out).toContain("See them in full with --list gaps.");
    const listed = await run("meta", "fix", d, "--dry-run", "--list", "gaps,guesses");
    expect(listed.out).toMatch(/Gaps:\n.*a\.jpg {2}missing taken, zone, place, alt/);
    expect(listed.out).not.toContain("See them in full");
  });

  test("lists the files that fail and exits 1", async () => {
    const d = scratch();
    const file = join(d, "broken.jpg");
    writeFileSync(file, "not a jpeg at all");
    const r = await run("meta", "fix", file, "--alt", "x");
    expect(r.code).toBe(1);
    expect(r.out).toContain("failed    1 file");
    expect(r.err).toContain("failed  ");
  });

  test("checks its flags", async () => {
    const d = scratch();
    await picture(d, "a.jpg");
    const cases = [
      [["--only", "times,colors"], '--only takes times, places, tags, words, format, not "colors"'],
      [["--shift", "later"], "--shift takes a time"],
      [["--zone", "Mars/Base"], "--zone takes -03:00"],
      [["--release", "maybe"], '--release takes unlimited, limited, not needed, none, not "maybe"'],
      [["--near", "close"], "--near takes a time and a distance"],
      [["--track", join(d, "none.gpx")], "can't read the track"],
      [["--track", join(d, "a.jpg")], "has no timed points"],
      [["--tags", "places|x"], "is not a tag"],
      [["--place", "Nowhereville"], 'no town named "Nowhereville"'],
      [["--list", "everything"], "--list takes changes, guesses, gaps"],
      [[join(d, "nope.jpg")], "no such file or folder"],
    ] as const;
    const results = await Promise.all(cases.map(([flags]) => run("meta", "fix", d, ...flags)));
    for (const [i, r] of results.entries()) {
      expect(r.code).toBe(2);
      expect(r.err).toContain(cases[i]?.[1]);
    }
    const ok = await run(
      "meta",
      "fix",
      d,
      "--zone",
      "America/Argentina/Ushuaia",
      "--near",
      "1h,1km",
      "--shift",
      "+1m",
      "--place",
      "Ushuaia",
      "--tags",
      "what|Penguin",
      "--release",
      "not needed",
      "--headline",
      "Penguin",
      "--only",
      "places,tags,words",
      "--dry-run",
      "--list",
      "guesses",
    );
    expect(ok.code).toBe(0);
    expect(ok.out).toContain('what: "" -> "Penguin"');
    expect(ok.out).toContain('release: "" -> "not needed"');
    expect(ok.out).toContain('headline: "" -> "Penguin"');
    expect(ok.out).toContain('town: "" -> "Ushuaia"');
    expect(ok.out).toContain("a.jpg  place: the center of Ushuaia, from --place");
  });
});

describe("meta show", { tags: ["sanity"] }, () => {
  test("every fact with where it came from, pairs and sidecars, as text or JSON", async () => {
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
    const text = await run("meta", "show", cr3, join(d, "IMG_1.jpg"), mov, join(d, "IMG_1.xmp"));
    expect(text.code).toBe(0);
    expect(text.out).toContain("camera       Canon EOS R8\n");
    expect(text.out).toContain("pairs with   ");
    expect(text.out).toContain('title        "Two\\nlines"   (sidecar XMP-dc:Title)');
    expect(text.out).toContain("rating       4   (sidecar XMP-xmp:Rating)");
    expect(text.out).toContain("UTC only     2024-12-24 13:00:00");
    expect(text.out).toContain("taken        -");
    const json = JSON.parse((await run("meta", "show", cr3, "--json")).out) as Record<
      string,
      unknown
    >[];
    expect(json[0]).toMatchObject({
      kind: "raw",
      camera: "Canon EOS R8",
      serial: "1",
      facts: { label: { value: "Green", from: "sidecar XMP-xmp:Label" } },
    });
    const none = await run("meta", "show", join(d, "IMG_1.xmp"));
    expect(none.code).toBe(1);
    expect(none.err).toContain("not a file meta reads");
  });
});

describe("meta sheet and apply", { tags: ["sanity"] }, () => {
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
    const sheet = join(d, "edits.csv");
    const made = await run("meta", "sheet", d, "-o", sheet, "--track", GPX, "--rating", "3+");
    expect(made.out).toContain("media meta sheet: 1 of 3 items to");
    let rows = fromCsv(readFileSync(sheet, "utf8"));
    expect(rows).toEqual([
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
    const all = await run("meta", "sheet", d, "-o", sheet, "--all", "--json");
    expect(JSON.parse(all.out)).toMatchObject({ rows: 3, items: 3 });
    rows = fromCsv(readFileSync(sheet, "utf8"));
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
    const csv = [
      header.join(","),
      ...rows.map((r) =>
        header
          .map((h) => {
            const v = edit[r["file"] ?? ""]?.[h] ?? r[h] ?? "";
            return /[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v;
          })
          .join(","),
      ),
    ].join("\r\n");
    writeFileSync(sheet, `﻿${csv}`);
    const dry = await run("meta", "apply", sheet, "--dry-run");
    expect(dry.out).toContain('IMG_1.CR3  label: "Green" -> ""');
    const done = await run("meta", "apply", sheet);
    expect(done.code).toBe(0);
    expect(tagsOf(join(d, "IMG_1.xmp"), "-XMP-xmp:Label", "-XMP-lr:HierarchicalSubject")).toEqual({
      SourceFile: join(d, "IMG_1.xmp"),
      "XMP-lr:HierarchicalSubject": ["Places|Antarctica", "Who|Mark", "Who|Ana", "What|Seal"],
    });
    expect(
      tagsOf(join(d, "IMG_1.jpg"), "-ExifIFD:DateTimeOriginal")["ExifIFD:DateTimeOriginal"],
    ).toBe("2024:12:24 10:06:00");
    expect(tagsOf(join(d, "doc.pdf"), "-PDF:Title")["PDF:Title"]).toBe("Paper\nfor ICML");
    expect((await run("meta", "apply", sheet, "--quiet")).out).toContain("changes   0 in 0 files");
  });

  test("a YAML sheet, on stdout as CSV, and sheets that are wrong", async () => {
    const d = scratch();
    await picture(d, "a.jpg", time("2024:12:24 10:05:00"));
    const yaml = join(d, "edits.yaml");
    await run("meta", "sheet", d, "-o", yaml, "--place", "Ushuaia");
    expect(readFileSync(yaml, "utf8")).toContain(
      '- file: a.jpg\n  guess: "place: the center of Ushuaia, from --place"\n',
    );
    writeFileSync(
      yaml,
      stringify([
        {
          file: "a.jpg",
          what: ["Seal", "Penguin"],
          rating: 5,
          caption: null,
          extra: "ignored",
          taken: "2024-12-24 10:07:00+01:00",
        },
      ]),
    );
    expect((await run("meta", "apply", yaml)).code).toBe(0);
    expect(
      tagsOf(join(d, "a.jpg"), "-XMP-xmp:Rating", "-ExifIFD:OffsetTimeOriginal"),
    ).toMatchObject({
      "XMP-xmp:Rating": 5,
      "ExifIFD:OffsetTimeOriginal": "+01:00",
    });
    writeFileSync(yaml, stringify([{ file: "a.jpg", what: "-" }]));
    expect((await run("meta", "apply", yaml)).code).toBe(0);
    expect(tagsOf(join(d, "a.jpg"), "-XMP-lr:HierarchicalSubject")).not.toHaveProperty(
      "XMP-lr:HierarchicalSubject",
    );

    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    expect((await run("meta", "sheet", join(d, "a.jpg"))).code).toBe(0);
    expect(String(write.mock.calls[0]?.[0])).toMatch(/^file,guess,taken,/);
    write.mockRestore();

    expect((await run("meta", "sheet", d, "-o", join(d, "x.txt"))).err).toContain(
      "a sheet is .csv, .yaml or .yml",
    );
    expect((await run("meta", "sheet", d, "--rating", "lots")).err).toContain(
      "--rating takes stars",
    );
    expect((await run("meta", "apply", yaml, yaml)).err).toContain("apply takes one sheet");
    writeFileSync(yaml, "file: a.jpg\n");
    expect((await run("meta", "apply", yaml)).err).toContain("the sheet must be a list of rows");
    const bad = join(d, "bad.csv");
    writeFileSync(
      bad,
      "file,taken,zone,rating,release\n,,,3,\na.jpg,soon,+99,9,maybe\n\nmissing.jpg,,,,\n",
    );
    const r = await run("meta", "apply", bad);
    expect(r.code).toBe(1);
    expect(r.err).toContain("row 2: no file");
    expect(r.err).toContain('row 3 (a.jpg): taken "soon" is not a time');
    expect(r.err).toContain('zone "+99" is not a zone');
    expect(r.err).toContain('rating "9" is not 0 to 5 stars');
    expect(r.err).toContain('release "maybe" is not one of unlimited, limited, not needed, none');
    expect(r.err).toContain("Nothing was written.");
    writeFileSync(bad, "file,zone,taken\nmissing.jpg,-03:00,\na.jpg,-,-\n");
    const cleared = await run("meta", "apply", bad, "--list", "changes");
    expect(cleared.code).toBe(0);
    expect(cleared.out).toContain('a.jpg  zone: "+01:00" -> ""');
    writeFileSync(bad, '"unclosed');
    expect((await run("meta", "apply", bad)).code).toBe(0);
  });
});
