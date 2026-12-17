// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The sync group in memory, on a scratch copy of the site's content, uploading to its local
// media folder.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { parse } from "yaml";
import { main } from "../../../src/cli.ts";
import { Output } from "../../../src/shared/output.ts";
import { removeCommand } from "../../../src/sync/remove.ts";
import { sendCommand } from "../../../src/sync/send.ts";
import {
  fakePdftoppm,
  other,
  pdf,
  photo,
  raw,
  scratch,
  tagsOf,
  video,
  type Tags,
} from "../../helpers/media.ts";
import { content, putRecord, siteCopy } from "../../helpers/site.ts";
import { sink } from "../shared/output.test.ts";

let site = "";

/** Runs the command, answering any question with `answer`. */
const run = async (args: string[], answer?: boolean) => {
  const out = sink();
  const err = sink();
  const code = await main(args, out, err, async () => answer);
  return { code, out: out.text, err: err.text };
};

type Rec = Record<string, unknown> & {
  files: (Record<string, unknown> & { n: number; name: string })[];
  runs: Record<string, unknown>[];
};
const record = (path: string): Rec =>
  parse(readFileSync(join(site, "src/content/media", `${path}.yaml`), "utf8")) as Rec;

/** Every file on the local host under an item. */
const hosted = (path: string): string[] => {
  const dir = join(site, "public/media", path);
  return existsSync(dir)
    ? (readdirSync(dir, { recursive: true, encoding: "utf8" }) as string[])
        .filter((f) => f.endsWith(".webp"))
        .toSorted()
    : [];
};

const ANT = "studio/albums/antarctica";

/** A picture's facts as a good export has them. */
const good = (when: string, extra: Tags = {}): Tags => ({
  "ExifIFD:DateTimeOriginal": when,
  "ExifIFD:OffsetTimeOriginal": "-03:00",
  "XMP-photoshop:City": "Ushuaia",
  "XMP-photoshop:Country": "Argentina",
  "XMP-iptcCore:CountryCode": "AR",
  "XMP-iptcCore:AltTextAccessibility": "A penguin",
  "XMP-xmp:Rating": 4,
  ...extra,
});

/** A film's facts as `media meta fix` leaves them. */
const FILM: Tags = {
  "Keys:CreationDate": "2024:12:28 10:30:00-03:00",
  "XMP-photoshop:City": "Ushuaia",
  "XMP-photoshop:Country": "Argentina",
  "XMP-iptcCore:CountryCode": "AR",
  "XMP-iptcCore:AltTextAccessibility": "Penguins on the shore",
};

/** A folder named Antarctica, with three pictures that pass and one that doesn't. */
const folder = async (): Promise<string> => {
  const d = join(scratch(), "2024-12 Antarctica");
  mkdirSync(d);
  await photo(
    d,
    "b.jpg",
    good("2024:12:28 10:00:00", { "XMP-lr:HierarchicalSubject": "what|seal" }),
    { color: "#111111" },
  );
  await photo(d, "a.jpg", good("2024:12:28 09:00:00"), { color: "#222222" });
  await photo(d, "c.jpg", good("2024:12:28 11:00:00"), { color: "#333333" });
  await photo(d, "d.jpg", good("2024:12:28 12:00:00", { "XMP-xmp:Rating": 1 }), {
    color: "#444444",
  });
  return d;
};

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MEDIA_SITE", site);
  vi.stubEnv("MEDIA_DRIVER", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sync", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("a folder no item has becomes a new album, then goes up in time order", async () => {
    const d = await folder();
    const dry = await run(["sync", d, "--dry-run"]);
    expect(dry).toMatchObject({ code: 0 });
    expect(dry.out).toContain("no item has these files, so it becomes a new album");
    expect(dry.out).toContain("it left out 1 picture");
    expect(dry.out).toMatch(/new +01 +a\.jpg\n +new +02 +b\.jpg\n +new +03 +c\.jpg/);
    expect(dry.out).toContain("new tags: what|seal");
    expect(dry.out).toContain("Dry run: nothing was sent.");
    expect(existsSync(join(site, "src/content/media", `${ANT}.yaml`))).toBe(false);

    expect(await run(["sync", d], false)).toMatchObject({
      code: 0,
      out: expect.stringContaining("Nothing made."),
    });

    const sent = await run(["sync", d, "--yes"]);
    expect(sent).toMatchObject({
      code: 0,
      out: expect.stringContaining(`${ANT}: 3 new. Sent 3 files.`),
    });
    const r = record(ANT);
    expect(r.next).toBe(4);
    expect(r.files.map((f) => [f.n, f.name])).toEqual([
      [1, "a.jpg"],
      [2, "b.jpg"],
      [3, "c.jpg"],
    ]);
    expect(r.files[1]).toMatchObject({
      taken: "2024-12-28T10:00:00-03:00",
      place: { town: "Ushuaia", country: "Argentina", code: "AR" },
      alt: "A penguin",
      tags: { what: ["seal"] },
      widths: [48],
    });
    expect(r.runs[0]).toMatchObject({
      counts: { new: 3 },
      files: { "01": "new", "02": "new", "03": "new" },
    });
    expect(hosted(ANT)).toHaveLength(3);
    expect(content(site, "labels.yaml")).toMatch(/- seal/);

    // A second run finds the album by its pictures, and nothing to do.
    const again = await run(["sync", d]);
    expect(again).toMatchObject({
      code: 0,
      out: expect.stringContaining(`${ANT}: 3 same. Nothing to send.`),
    });
  });

  test("each outcome, and a published picture that no longer passes", async () => {
    const d = await folder();
    await run(["catalog", "new", "album", ANT, "--from", d, "--yes"]);
    expect((await run(["sync", d, "--yes"])).code).toBe(0);
    const before = record(ANT);

    // a: new facts; b: renamed; c: new pixels; d: now passes; a lost copy of 01; e: gone.
    await photo(
      d,
      "a.jpg",
      good("2024:12:28 09:00:00", { "XMP-iptcCore:AltTextAccessibility": "Two penguins" }),
      { color: "#222222" },
    );
    rmSync(join(d, "b.jpg"));
    await photo(
      d,
      "b-renamed.jpg",
      good("2024:12:28 10:00:00", { "XMP-lr:HierarchicalSubject": "what|seal" }),
      { color: "#111111" },
    );
    await photo(d, "c.jpg", good("2024:12:28 11:00:00"), { color: "#999999" });
    await photo(d, "d.jpg", good("2024:12:28 12:00:00"), { color: "#444444" });
    const first = before.files[0] as unknown as { version: string };
    rmSync(join(site, "public/media", ANT, "01", `48-${first.version}.webp`));

    const sent = await run(["sync", d, "--yes", "--json"]);
    expect(sent.code).toBe(0);
    const result = JSON.parse(sent.out) as { items: { counts: Record<string, number> }[] };
    expect(result.items[0]?.counts).toEqual({ repaired: 1, "re-edited": 1, renamed: 1, new: 1 });

    // 01's facts changed too, but a lost copy goes up again with them.
    await photo(
      d,
      "a.jpg",
      good("2024:12:28 09:00:00", { "XMP-iptcCore:AltTextAccessibility": "Three penguins" }),
      { color: "#222222" },
    );
    rmSync(join(d, "c.jpg"));
    await photo(d, "d.jpg", good("2024:12:28 12:00:00", { "XMP-xmp:Rating": 2 }), {
      color: "#444444",
    });
    const later = await run(["sync", d, "--yes"]);
    expect(later.code).toBe(0);
    expect(later.out).toMatch(/details changed +01 +a\.jpg/);
    expect(later.out).toMatch(/missing +03 +c\.jpg/);
    expect(later.err).toContain(
      `${ANT}: 04 d.jpg is on the site but no longer passes the rule; to take it off: media sync remove ${ANT} 04`,
    );
    const r = record(ANT);
    expect(r.files.map((f) => [f.n, f.name, f.alt])).toEqual([
      [1, "a.jpg", "Three penguins"],
      [2, "b-renamed.jpg", "A penguin"],
      [3, "c.jpg", "A penguin"],
      [4, "d.jpg", "A penguin"],
    ]);
    expect(r.runs[0]).toMatchObject({ counts: { "details changed": 1, same: 1, missing: 1 } });
  });

  test("never sends a named person with no model release, even with --allow-gaps", async () => {
    const d = join(scratch(), "People");
    mkdirSync(d);
    const who = { "XMP-lr:HierarchicalSubject": ["Who|Smith family|Ana", "Who|Pets|Rex"] };
    await photo(d, "a.jpg", good("2024:12:28 09:00:00", who));
    putRecord(site, "studio/albums/people", { kind: "album" });
    const stopped = await run(["sync", d, "--to", "studio/albums/people", "--allow-gaps", "--yes"]);
    expect(stopped.code).toBe(1);
    expect(stopped.err).toContain("a.jpg: names Ana with no model release");
    expect(stopped.err).toContain("--release unlimited");
    expect(stopped.out).toContain("Nothing sent: no model release.");

    await photo(
      d,
      "a.jpg",
      good("2024:12:28 09:00:00", { ...who, "XMP-plus:ModelReleaseStatus#": "MR-UMR" }),
    );
    const sent = await run(["sync", d, "--to", "studio/albums/people", "--yes"]);
    expect(sent).toMatchObject({ code: 0, err: "" });
    expect(record("studio/albums/people").files[0]).toMatchObject({
      release: "unlimited",
      creator: "Mark Kurtz",
      tags: { who: ["Smith family|Ana", "Pets|Rex"] },
    });
  });

  test("stops on gaps with the commands that fill them, unless told to go anyway", async () => {
    const d = join(scratch(), "Gaps");
    mkdirSync(d);
    await photo(d, "a.jpg", { "XMP-xmp:Rating": 5 }, { color: "#123456" });
    await photo(
      d,
      "b.jpg",
      good("2024:12:28 09:00:00", { "XMP-iptcCore:AltTextAccessibility": "" }),
      { color: "#654321" },
    );
    putRecord(site, "studio/albums/gaps", { kind: "album" });
    const stopped = await run(["sync", d, "--to", "studio/albums/gaps", "--yes"]);
    expect(stopped.code).toBe(1);
    expect(stopped.err).toContain("a.jpg: no time, place and alt text");
    expect(stopped.err).toContain("b.jpg: no alt text");
    expect(stopped.err).toContain("media meta fix");
    expect(stopped.err).toContain("media meta sheet");
    expect(stopped.out).toContain("Nothing sent: fill the gaps first.");

    const anyway = await run(["sync", d, "--to", "album", "gaps", "--allow-gaps", "--yes"]);
    expect(anyway.code).toBe(0);
    const r = record("studio/albums/gaps");
    expect(r.files.map((f) => f.draft)).toEqual([true, true]);
    expect(r.runs[0]).toMatchObject({ notes: ["sent with gaps: b.jpg, a.jpg"] });

    const onlyTime = join(scratch(), "Zone");
    mkdirSync(onlyTime);
    await photo(
      onlyTime,
      "z.jpg",
      good("2024:12:28 09:00:00", { "ExifIFD:OffsetTimeOriginal": "" }),
      { color: "#777777" },
    );
    const zone = await run(["sync", onlyTime, "--to", "studio/albums/gaps", "--yes"]);
    expect(zone.err).toContain("media meta fix");
    expect(zone.err).not.toContain("media meta sheet");
  });

  test("alt text alone is filled with a sheet", async () => {
    const d = join(scratch(), "Alt");
    mkdirSync(d);
    await photo(
      d,
      "a.jpg",
      good("2024:12:28 09:00:00", { "XMP-iptcCore:AltTextAccessibility": "" }),
    );
    putRecord(site, "studio/albums/alt", { kind: "album" });
    const stopped = await run(["sync", d, "--to", "studio/albums/alt", "--yes"]);
    expect(stopped.err).toContain("media meta sheet");
    expect(stopped.err).not.toContain("media meta fix");
  });

  test("--json prints one result, a new album's making included", async () => {
    const d = await folder();
    const dry = await run(["sync", d, "--dry-run", "--json"]);
    const result = JSON.parse(dry.out) as {
      storage: string;
      items: { path: string; sent: boolean }[];
    };
    expect(result.storage).toMatch(/^local/);
    expect(result.items).toMatchObject([{ path: ANT, sent: false }]);
  });

  test(
    "a town's center comes from its name, else from the nearest town to the picture",
    { timeout: 60_000 },
    async () => {
      const d = join(scratch(), "Towns");
      mkdirSync(d);
      const at = (name: string, color: string, tags: Tags) =>
        photo(d, name, good("2024:12:28 09:00:00", tags), { color });
      await at("named.jpg", "#100000", {
        "XMP-photoshop:City": "Ushuaia",
        "XMP-iptcCore:CountryCode": "",
      });
      await at("near.jpg", "#200000", {
        "XMP-photoshop:City": "Nowhere Camp",
        "GPS:GPSLatitude": 54.8,
        "GPS:GPSLatitudeRef": "S",
        "GPS:GPSLongitude": 68.3,
        "GPS:GPSLongitudeRef": "W",
      });
      await at("unknown.jpg", "#300000", { "XMP-photoshop:City": "Nowhere Camp" });
      await at("blank.jpg", "#400000", { "ExifIFD:ISO": 0 });
      putRecord(site, "studio/albums/towns", { kind: "album" });
      expect((await run(["sync", d, "--to", "studio/albums/towns", "--yes"])).code).toBe(0);
      const pins = Object.fromEntries(
        record("studio/albums/towns").files.map((f) => [
          f.name,
          (f.place as { pin?: number[] }).pin,
        ]),
      );
      expect(pins["named.jpg"]?.[0]).toBeCloseTo(-54.8, 0);
      expect(pins["near.jpg"]?.[0]).toBeCloseTo(-54.8, 0);
      expect(pins["unknown.jpg"]).toBeUndefined();
    },
  );

  test("a file exiftool finds no pixels in stays", async () => {
    const d = join(scratch(), "Broken");
    mkdirSync(d);
    await photo(d, "good.jpg", good("2024:12:28 09:00:00"));
    writeFileSync(join(d, "broken.jpg"), "not really a JPEG");
    putRecord(site, "studio/albums/broken", { kind: "album" });
    const dry = await run(["sync", d, "--to", "studio/albums/broken", "--dry-run"]);
    expect(dry.out).toMatch(/broken\.jpg: (exiftool found no pixels to fingerprint|not a picture)/);
    expect(dry.out).toContain("1 new");
  });

  test(
    "RAW files and kinds the item doesn't take stay, and the rule's flags choose pictures",
    { timeout: 60_000 },
    async () => {
      const d = await folder();
      raw(d, "IMG_9.CR3");
      video(d, "film.mp4", FILM, { color: "navy" });
      other(d, "notes.txt");
      writeFileSync(join(d, "Thumbs.db"), "x");
      writeFileSync(join(d, "empty.csv"), "");
      putRecord(site, ANT, { kind: "album", select: "5+ stars" });
      const own = await run(["sync", d, "--to", ANT, "--dry-run"]);
      expect(own.out).toContain(
        "rule for pictures: 5+ stars, from the item's own rule; it left out 4 pictures",
      );
      expect(own.out).toContain("IMG_9.CR3: a RAW file never goes up; export it from Lightroom");
      expect(own.out).toContain("notes.txt: an album takes no 3D, CAD or data files, so it stays");
      expect(own.out).toContain("empty.csv: it is empty, so it stays");
      expect(own.out).not.toContain("Thumbs.db");
      // The rule picks pictures only: the film goes whatever it is rated.
      expect(own.out).toContain(`${ANT}: 1 new. Dry run: nothing was sent.`);
      const all = await run(["sync", d, "--to", ANT, "--all", "--dry-run", "--quiet"]);
      expect(all.out).toBe(`${ANT}: 5 new. Dry run: nothing was sent.\n`);
      const asked = await run(["sync", d, "--to", ANT, "--rating", "4+"], false);
      expect(asked.out).toContain(`${ANT}: 4 new. Nothing sent.`);
      const kept = await run(["sync", d, "--to", ANT, "--all", "--tags-mode", "keep", "--yes"]);
      expect(kept.code).toBe(0);
    },
  );

  test("a record's files keep their words, and tags join by the mode", async () => {
    const d = await folder();
    putRecord(site, ANT, { kind: "album" });
    await run(["sync", d, "--to", ANT, "--yes"]);
    await run(["catalog", "set", ANT, "2", "--caption", "Resting", "--tags", "what|ice"]);
    const kept = await run(["sync", d, "--tags-mode", "keep", "--yes"]);
    expect(kept.out).toContain("3 same");
    expect(record(ANT).files[1]).toMatchObject({
      caption: "Resting",
      tags: { what: ["seal", "ice"] },
    });
    await run(["sync", d, "--tags-mode", "replace", "--yes"]);
    expect(record(ANT).files[1]).toMatchObject({ caption: "Resting", tags: { what: ["seal"] } });
  });

  test("a folder named like an album without its pictures goes to that album", async () => {
    const d = await folder();
    putRecord(site, ANT, { kind: "album" });
    const sent = await run(["sync", d, "--dry-run"]);
    expect(sent.out).toContain(`${ANT} ← `);
    expect(sent.out).not.toContain("becomes a new album");
  });

  test("refuses what it can't send", async () => {
    const d = await folder();
    expect(await run(["sync", d, "--dev"])).toMatchObject({
      code: 2,
      err: expect.stringContaining("only client galleries take --dev"),
    });
    expect(await run(["sync", d, "--tags-mode", "merge"])).toMatchObject({
      code: 2,
      err: expect.stringContaining("--tags-mode is add, keep or replace"),
    });
    expect(await run(["sync", d, "--to", "album"])).toMatchObject({
      code: 2,
      err: expect.stringContaining("--to album needs the item"),
    });
    expect(await run(["sync", d, "--to", "studio/albums/nowhere"])).toMatchObject({
      code: 1,
      err: expect.stringContaining(
        "studio/albums/nowhere has no record: make it with media catalog new album",
      ),
    });
    putRecord(site, "professional/research/a-paper", { kind: "paper" });
    expect(await run(["sync", d, "--to", "professional/research/a-paper"])).toMatchObject({
      code: 0,
      out: expect.stringContaining("a.jpg: a paper takes no pictures, so it stays"),
    });
    expect(await run(["sync", d])).toMatchObject({ code: 3 });
    expect(await run(["sync"])).toMatchObject({
      code: 0,
      out: expect.stringContaining("is short for `media sync send`"),
    });
    expect(await run(["sync", "send"])).toMatchObject({
      code: 2,
      err: expect.stringContaining("name the files or folders"),
    });
  });
});

/** Every file on the local host under an item, of any kind. */
const everything = (path: string): string[] => {
  const dir = join(site, "public/media", path);
  return existsSync(dir)
    ? (readdirSync(dir, { recursive: true, encoding: "utf8" }) as string[])
        .filter((f) => /\.\w+$/.test(f))
        .map((f) => f.replace(/[0-9a-f]{8}/, "<v>"))
        .toSorted()
    : [];
};

describe("films, PDFs and downloads", { tags: ["smoke"], timeout: 60_000 }, () => {
  const PROJECT = "lab/projects/bench";
  const TALK = "professional/speaking/a-talk";

  beforeEach(async () => {
    vi.stubEnv("MEDIA_PDFTOPPM", await fakePdftoppm());
  });

  test("each goes up its own way, and the record keeps what the site shows", async () => {
    const d = join(scratch(), "Bench");
    mkdirSync(d);
    video(d, "build.mov", FILM, { width: 128, height: 72, seconds: 1 });
    pdf(d, "Bench Plans.pdf", { "PDF:Title": "Bench plans" });
    other(d, "leg.3mf");
    await photo(d, "done.jpg", good("2024:12:28 09:00:00"));
    putRecord(site, PROJECT, { kind: "project" });
    const sent = await run(["sync", d, "--to", PROJECT, "--yes"]);
    expect(sent).toMatchObject({ code: 0, err: "" });
    expect(sent.out).toContain(`${PROJECT}: 4 new. Sent 4 files.`);
    const [still, film, plans, leg] = record(PROJECT).files;
    expect(still).toMatchObject({ kind: "image", name: "done.jpg" });
    expect(film).toMatchObject({
      kind: "video",
      name: "build.mov",
      // Never made larger than the film.
      width: 128,
      height: 72,
      copies: [1080],
      duration: "0:01",
      taken: "2024-12-28T10:30:00-03:00",
      place: { town: "Ushuaia", country: "Argentina", code: "AR" },
      alt: "Penguins on the shore",
      license: "CC BY-NC 4.0",
      creator: "Mark Kurtz",
      copyright: "© 2024 Mark Kurtz",
    });
    expect(film?.["preview"]).toMatch(/^data:image\/webp;base64,/);
    expect(plans).toMatchObject({
      kind: "pdf",
      name: "Bench Plans.pdf",
      title: "Bench plans",
      pages: 1,
      width: 300,
      height: 400,
      widths: [300],
    });
    expect(plans?.["license"]).toBeUndefined();
    expect(plans?.["draft"]).toBeUndefined();
    expect(leg).toMatchObject({ kind: "file", name: "leg.3mf", bytes: 21, type: "model/3mf" });
    expect(everything(PROJECT)).toEqual([
      "01/48-<v>.webp",
      "02/poster-<v>.jpg",
      "02/video-1080p-<v>.mp4",
      "03/300-<v>.webp",
      "03/<v>/bench-plans.pdf",
      "04/<v>/leg.3mf",
    ]);
    // A film's copies carry no metadata: no place, no time, no words.
    const copy = join(
      site,
      "public/media",
      PROJECT,
      "02",
      readdirSync(join(site, "public/media", PROJECT, "02")).find((f) =>
        f.endsWith(".mp4"),
      ) as string,
    );
    const tags = tagsOf(copy, "-XMP:all", "-Keys:all", "-UserData:all", "-ItemList:all");
    expect(Object.keys(tags).filter((k) => k !== "SourceFile")).toEqual([]);

    // Nothing changed: all the same. A new name for a download is a new address.
    expect((await run(["sync", d, "--to", PROJECT, "--yes", "--quiet"])).out).toBe(
      `${PROJECT}: 4 same. Nothing to send.\n`,
    );
    renameSync(join(d, "leg.3mf"), join(d, "Leg v2.3mf"));
    const renamed = await run(["sync", d, "--to", PROJECT, "--yes"]);
    expect(renamed.out).toContain("repaired         04  Leg v2.3mf");
    expect(everything(PROJECT)).toContain("04/<v>/leg-v2.3mf");
  });

  test("a 4K film gets a 4K copy too", { timeout: 120_000 }, async () => {
    const d = join(scratch(), "Big");
    mkdirSync(d);
    video(d, "big.mp4", FILM, { width: 3840, height: 2160, seconds: 0.1 });
    putRecord(site, ANT, { kind: "album" });
    expect((await run(["sync", d, "--to", ANT, "--yes"])).code).toBe(0);
    expect(record(ANT).files[0]).toMatchObject({ copies: [1080, 2160], width: 1920 });
    expect(everything(ANT)).toEqual([
      "01/poster-<v>.jpg",
      "01/video-1080p-<v>.mp4",
      "01/video-2160p-<v>.mp4",
    ]);
  });

  test("a talk's slides are all rights reserved; a film with gaps stops", async () => {
    const d = join(scratch(), "Talk");
    mkdirSync(d);
    pdf(d, "slides.pdf");
    putRecord(site, TALK, { kind: "talk" });
    expect((await run(["sync", d, "--to", TALK, "--yes"])).code).toBe(0);
    expect(record(TALK).files[0]).toMatchObject({ kind: "pdf", license: "All rights reserved" });
    video(d, "talk.mp4");
    const stopped = await run(["sync", d, "--to", TALK, "--yes"]);
    expect(stopped.code).toBe(1);
    expect(stopped.err).toContain("talk.mp4: no time, place and alt text");
  });

  test("a PDF with no pages, or one that can't be drawn, stays or stops", async () => {
    const d = join(scratch(), "Papers");
    mkdirSync(d);
    writeFileSync(join(d, "broken.pdf"), "%PDF-1.4 not really");
    pdf(d, "paper.pdf");
    putRecord(site, "professional/research/a-paper", { kind: "paper" });
    vi.stubEnv("MEDIA_PDFTOPPM", join(scratch(), "no-such-pdftoppm"));
    const failed = await run(["sync", d, "--to", "professional/research/a-paper", "--yes"]);
    expect(failed.out).toMatch(
      /broken\.pdf: (exiftool found no pages in it|exiftool could not read it)/,
    );
    expect(failed).toMatchObject({ code: 1, err: expect.stringContaining("could not draw") });
  });
});

describe("run on their own", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("a run with no command line still records what ran", async () => {
    const d = await folder();
    putRecord(site, ANT, { kind: "album" });
    const output = new Output({ json: false, quiet: true }, sink(), sink());
    expect(await sendCommand.run({ output, flags: { yes: true, to: ANT }, words: [d] })).toBe(0);
    expect(record(ANT).runs[0]).toMatchObject({ command: "media sync" });
    expect(await removeCommand.run({ output, flags: { yes: true }, words: [ANT, "1"] })).toBe(0);
    expect(record(ANT).runs[0]).toMatchObject({ command: "media sync remove" });
  });
});

/** What a picture was taken with, as the camera writes it. */
const shot = (make: string, model: string, lens?: string): Tags => ({
  "IFD0:Make": make,
  "IFD0:Model": model,
  ...(lens ? { "ExifIFD:LensModel": lens } : {}),
});

describe("cameras and lenses", { tags: ["sanity"], timeout: 60_000 }, () => {
  test("records take Toolkit's names, new gear joins Toolkit, and the album's facts fill in", async () => {
    const d = join(scratch(), "Antarctica");
    mkdirSync(d);
    await photo(
      d,
      "a.jpg",
      good("2024:12:28 09:00:00", shot("Canon", "Canon EOS R5m2", "RF100-500mm F4.5-7.1 L IS USM")),
      { color: "#121212" },
    );
    await photo(
      d,
      "b.jpg",
      good("2024:12:28 10:00:00", shot("Canon", "Canon EOS R5m2", "RF100-500mm F4.5-7.1 L IS USM")),
      { color: "#232323" },
    );
    await photo(
      d,
      "c.jpg",
      good("2024:12:28 11:00:00", shot("Canon", "Canon EOS R6m2", "RF-S10-18mm F4.5-6.3 IS STM")),
      { color: "#343434" },
    );
    await photo(d, "d.jpg", good("2024:12:28 12:00:00", shot("Google", "Pixel 9 Pro")), {
      color: "#454545",
    });
    putRecord(site, ANT, { kind: "album" });
    const toolkit = content(site, "toolkit.yaml");

    const dry = await run(["sync", d, "--to", ANT, "--dry-run"]);
    expect(dry.out).toContain(
      "new gear: EOS R6 Mark II (added to Toolkit's Cameras › Canon bodies)",
    );
    expect(dry.out).toContain(
      "new gear: RF-S10-18mm F4.5-6.3 IS STM (added to Toolkit's Lenses › APS-C)",
    );
    expect(dry.out).toContain(
      'new gear: Google Pixel 9 Pro (not on Toolkit: add {name: "Google Pixel 9 Pro"}',
    );
    expect(dry.out).toContain(
      "album's camera: EOS R5 Mark II, EOS R6 Mark II and Google Pixel 9 Pro",
    );
    const json = JSON.parse((await run(["sync", d, "--to", ANT, "--dry-run", "--json"])).out) as {
      items: { albumFacts: Record<string, string> }[];
    };
    expect(json.items[0]?.albumFacts).toMatchObject({
      camera: "EOS R5 Mark II, EOS R6 Mark II and Google Pixel 9 Pro",
    });
    expect(content(site, "toolkit.yaml")).toBe(toolkit);

    expect(await run(["sync", d, "--to", ANT, "--yes"])).toMatchObject({ code: 0 });
    const files = record(ANT).files;
    expect(files.map((f) => f["camera"])).toEqual([
      "EOS R5 Mark II",
      "EOS R5 Mark II",
      "EOS R6 Mark II",
      "Google Pixel 9 Pro",
    ]);
    expect(files[0]).toMatchObject({ lens: "RF100-500mm F4.5-7.1 L IS USM" });
    const after = content(site, "toolkit.yaml");
    expect(after).toContain(
      '              - {name: "EOS R50 V"}\n              - {name: "EOS R6 Mark II"}\n',
    );
    expect(after).toContain(
      '              - {name: "RF-S18-45mm F4.5-6.3 IS STM"}\n              - {name: "RF-S10-18mm F4.5-6.3 IS STM"}\n',
    );
    expect(after.split("\n").length).toBe(toolkit.split("\n").length + 2);
    const album = parse(content(site, "studio/antarctica.yaml")) as Record<string, string>;
    expect(album["camera"]).toBe("EOS R5 Mark II, EOS R6 Mark II and Google Pixel 9 Pro");
    expect(album["lenses"]).toBe("RF100-500mm F4.5-7.1 L IS USM and RF-S10-18mm F4.5-6.3 IS STM");
    expect(record(ANT).runs[0]).toMatchObject({
      notes: expect.arrayContaining([
        expect.stringContaining("new gear: EOS R6 Mark II"),
        "album's camera: EOS R5 Mark II, EOS R6 Mark II and Google Pixel 9 Pro",
      ]),
    });

    // Run again: nothing is new, and the album's facts already say it.
    const again = await run(["sync", d, "--to", ANT, "--yes"]);
    expect(again.out).not.toContain("new gear");
    expect(again.out).not.toContain("album's camera");

    // Nothing to send, but Toolkit lost a camera and the album's fact was typed over: a run puts
    // both back, after asking.
    const kit = join(site, "src/content/toolkit.yaml");
    writeFileSync(kit, after.replace('              - {name: "EOS R6 Mark II"}\n', ""));
    const albumFile = join(site, "src/content/studio/antarctica.yaml");
    writeFileSync(
      albumFile,
      content(site, "studio/antarctica.yaml").replace(/^camera: .*$/m, "camera: Typed by hand"),
    );
    const look = await run(["sync", d, "--to", ANT, "--dry-run"]);
    expect(look.out).toContain(
      "new gear: EOS R6 Mark II (added to Toolkit's Cameras › Canon bodies)",
    );
    expect(look.out).toContain(
      "album's camera: EOS R5 Mark II, EOS R6 Mark II and Google Pixel 9 Pro",
    );
    expect(look.out).not.toContain("Pixel 9 Pro (not on Toolkit");
    expect(look.out).toContain("Dry run: nothing was changed.");
    expect(content(site, "toolkit.yaml")).not.toContain("EOS R6 Mark II");
    expect((await run(["sync", d, "--to", ANT], false)).out).toContain("Nothing changed.");
    expect(content(site, "toolkit.yaml")).not.toContain("EOS R6 Mark II");
    const fixed = await run(["sync", d, "--to", ANT, "--yes"]);
    expect(fixed.out).toContain("Its gear is up to date.");
    expect(content(site, "toolkit.yaml")).toBe(after);
    expect(record(ANT).runs[0]).toMatchObject({
      notes: [
        "new gear: EOS R6 Mark II (added to Toolkit's Cameras › Canon bodies)",
        "album's camera: EOS R5 Mark II, EOS R6 Mark II and Google Pixel 9 Pro",
      ],
    });
    const back = parse(content(site, "studio/antarctica.yaml")) as Record<string, string>;
    expect(back["camera"]).toBe("EOS R5 Mark II, EOS R6 Mark II and Google Pixel 9 Pro");

    // A picture the rule now leaves out stays on the site, so its camera stays in the facts.
    const strict = await run(["sync", d, "--to", ANT, "--keyword", "none-has-this", "--dry-run"]);
    expect(strict.out).not.toContain("album's camera");

    // Taking out the only R6 picture takes the R6 off the album's facts.
    const removed = await run(["sync", "remove", ANT, "3", "--yes"]);
    expect(removed.out).toContain("album's camera: EOS R5 Mark II and Google Pixel 9 Pro");
    expect(record(ANT).runs[0]).toMatchObject({
      notes: [
        "album's camera: EOS R5 Mark II and Google Pixel 9 Pro",
        "album's lenses: RF100-500mm F4.5-7.1 L IS USM",
      ],
    });
  });
});

describe("sync remove", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("takes named files out, by number or name, and never gives their numbers again", async () => {
    const d = await folder();
    putRecord(site, ANT, { kind: "album" });
    await run(["sync", d, "--to", ANT, "--yes"]);
    await run(["catalog", "set", ANT, "--cover", "2"]);
    await run(["catalog", "set", ANT, "--order", "list", "3", "2", "1"]);

    expect(await run(["sync", "remove", ANT])).toMatchObject({
      code: 2,
      err: expect.stringContaining("nothing goes unnamed"),
    });
    expect(await run(["sync", "remove", ANT, "9"])).toMatchObject({
      code: 2,
      err: expect.stringContaining("has no file 9: its files are 01 02 03"),
    });
    expect(await run(["sync", "remove", "studio/albums/nowhere", "1"])).toMatchObject({
      code: 1,
      err: expect.stringContaining("has no record"),
    });
    expect(await run(["sync", "remove", ANT, "2", "--dry-run"])).toMatchObject({
      code: 0,
      out: expect.stringContaining("Dry run: nothing was removed."),
    });
    expect(await run(["sync", "remove", ANT, "2"], false)).toMatchObject({
      code: 0,
      out: expect.stringContaining("Nothing removed."),
    });

    const gone = await run(["sync", "remove", ANT, "02", "C.JPG", "2", "--yes"]);
    expect(gone.out).toMatch(/removed +02 +b\.jpg\n +removed +03 +c\.jpg/);
    const r = record(ANT);
    expect(r.files.map((f) => f.n)).toEqual([1]);
    expect(r.cover).toBeUndefined();
    expect(r.list).toEqual([1]);
    expect(r.next).toBe(4);
    expect(r.runs[0]).toMatchObject({
      counts: { removed: 2 },
      files: { "02": "removed", "03": "removed" },
    });

    putRecord(site, "studio/albums/empty", { kind: "album" });
    expect(await run(["sync", "remove", "studio/albums/empty", "1"])).toMatchObject({
      code: 2,
      err: expect.stringContaining("its files are none yet"),
    });

    await run(["catalog", "set", ANT, "--cover", "1"]);
    await run(["sync", "remove", ANT, "1", "--yes"]);
    putRecord(site, ANT, { ...record(ANT), order: "time", list: undefined });
    const back = await run(["sync", d, "--to", ANT, "--yes", "--quiet"]);
    expect(back.out).toBe(
      `${ANT}: 3 new. Sent 3 files. Commit its record, and the site shows them on its next deploy.\n`,
    );
    expect(record(ANT).files.map((f) => f.n)).toEqual([4, 5, 6]);
    await run(["catalog", "set", ANT, "--cover", "6"]);
    await run(["sync", "remove", ANT, "4", "--yes"]);
    expect(record(ANT)).toMatchObject({ cover: 6 });
    expect(record(ANT).list).toBeUndefined();
  });
});
