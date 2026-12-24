// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A folder as the app shows it: stacks across its subfolders, and where each stands with the items
// and galleries it goes to. On a scratch copy of the site, with a local host and client bucket.
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CachedExifTool, Caches } from "../../../src/app/cache.ts";
import {
  type FolderView,
  scanFolder,
  type Scanner,
  SOURCE_OF_EXPORT,
  TIFF_ALONE,
} from "../../../src/app/scan.ts";
import { galleryReader, groupOf, mostUrgent, type Standing } from "../../../src/app/status.ts";
import { readRecord, recordPath, writeRecord } from "../../../src/catalog/records.ts";
import { Gazetteer } from "../../../src/meta/places.ts";
import { probe } from "../../../src/sync/make/video.ts";
import type { Route, Routes } from "../../../src/sync/settings.ts";
import {
  ADOBE_RGB,
  CAMERA,
  fakePdftoppm,
  pdf,
  photo,
  profiled,
  raw,
  scratch,
  sidecar,
  type Tags,
} from "../../helpers/media.ts";
import { siteCopy } from "../../helpers/site.ts";
import { syncNow, tick, tickAll, untick } from "../../helpers/sync.ts";
import { tickedDir } from "../../../src/sync/ticked.ts";

/** Routes that send one folder's files where the list says, and every other folder nowhere. */
/** An album the site has no file for. */
const NEW = "studio/albums/not-made";

const only =
  (folder: string, ...to: Route[]): Routes =>
  (dir) =>
    dir === folder ? to : [];

const caches = new Caches();
const tool = new CachedExifTool(caches);
const scanner = (gallery: Scanner["gallery"] = galleryReader(false)): Scanner => ({
  tool,
  places: new Gazetteer(tool),
  probe,
  gallery,
});

const ANT = "studio/albums/antarctica";
const LEE = "studio/clients/lee-party";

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

/** A capture time on Dec 28, 2024, at an hour. */
const at = (hour: number): Tags => ({ "ExifIFD:DateTimeOriginal": `2024:12:28 ${hour}:00:00` });

/** Each stack's file names and statuses. */
const statuses = (view: FolderView): Record<string, string[]> =>
  Object.fromEntries(
    view.stacks.map((s) => [
      s.files.map((f) => f.name).join("+"),
      s.standings.map((x) => x.status),
    ]),
  );

beforeEach(async () => {
  vi.stubEnv("MEDIA_SITE", siteCopy());
  vi.stubEnv("MEDIA_DRIVER", "");
  vi.stubEnv("MEDIA_CLIENT_DIR", scratch());
  vi.stubEnv("MEDIA_PDFTOPPM", await fakePdftoppm());
  vi.stubEnv("CI", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await tool.close();
  caches.close();
});

/** A standing with the album. */
const standing = (status: Standing["status"]): Standing => ({ to: ANT, status });

/** Every folder goes to the one album. */
const toAnt: Routes = () => [{ item: ANT }];

describe("statuses", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("with an item: online, local and out of sync", async () => {
    const root = join(scratch(), "2024-12 Antarctica");
    mkdirSync(root);
    const d = root;
    for (const [name, when, color] of [
      ["a.jpg", "09", "#111111"],
      ["b.jpg", "10", "#222222"],
      ["c.jpg", "11", "#333333"],
      ["g.jpg", "12", "#444444"],
      ["k.jpg", "17", "#aaaaaa"],
      ["m.jpg", "18", "#cccccc"],
    ] as const)
      // oxlint-disable-next-line no-await-in-loop -- a few pictures, in turn
      await photo(d, name, good(`2024:12:28 ${when}:00:00`), { color });
    tickAll(ANT, d);
    await syncNow([d]);
    // The folder's item is the one with its pictures, with no settings file.
    expect(statuses(await scanFolder(scanner(), root, [root]))).toMatchObject({
      "a.jpg": ["public"],
    });

    await photo(d, "b.jpg", good("2024:12:28 10:00:00"), { color: "#999999" });
    await photo(d, "c.jpg", good("2024:12:28 11:00:00", { "XMP-xmp:Rating": 1 }), {
      color: "#333333",
    });
    rmSync(join(d, "g.jpg"));
    await photo(d, "d.jpg", good("2024:12:28 13:00:00", { "XMP-xmp:Rating": 1 }), {
      color: "#555555",
    });
    await photo(d, "e.jpg", good("2024:12:28 14:00:00"), { color: "#666666" });
    await photo(
      d,
      "f.jpg",
      good("2024:12:28 15:00:00", { "XMP-iptcCore:AltTextAccessibility": "" }),
      {
        color: "#777777",
      },
    );
    await photo(
      d,
      "h.jpg",
      good("2024:12:28 16:00:00", { "XMP-lr:HierarchicalSubject": "who|Alex" }),
      {
        color: "#888888",
      },
    );
    // The same pixels, now naming someone with no release: it can't go until there is one.
    await photo(
      d,
      "k.jpg",
      good("2024:12:28 17:00:00", { "XMP-lr:HierarchicalSubject": "who|Sam" }),
      { color: "#aaaaaa" },
    );
    // The same pixels with a new caption: Sync sends its details again.
    await photo(d, "m.jpg", good("2024:12:28 18:00:00", { "XMP-dc:Description": "Ice at dawn" }), {
      color: "#cccccc",
    });
    mkdirSync(join(root, "originals"));
    raw(join(root, "originals"), "IMG_9.CR3", {
      "ExifIFD:DateTimeOriginal": "2024:12:29 08:00:00",
    });
    // A RAW with no export in a folder that goes somewhere is blocked there, for the export.
    raw(d, "IMG_8.CR3", { "ExifIFD:DateTimeOriginal": "2024:12:29 07:00:00" });
    pdf(d, "notes.pdf");
    tick(
      ANT,
      ["e.jpg", "f.jpg", "h.jpg", "IMG_8.CR3"].map((f) => join(d, f)),
    );
    untick(ANT, [join(d, "c.jpg")]);
    const routes = only(d, { item: ANT });
    const view = await scanFolder(scanner(), root, [root], {}, routes);
    expect(view.problems).toEqual([
      "IMG_8.CR3: a RAW with no export",
      "originals/IMG_9.CR3: a RAW with no export",
    ]);
    expect(statuses(view)).toEqual({
      "a.jpg": ["public"],
      "b.jpg": ["changed"],
      "c.jpg": ["deselected"],
      "d.jpg": ["not selected"],
      "e.jpg": ["ready"],
      "f.jpg": ["blocked"],
      "h.jpg": ["blocked"],
      "k.jpg": ["blocked"],
      "m.jpg": ["changed"],
      "IMG_8.CR3": ["blocked"],
      "originals/IMG_9.CR3": [],
      "notes.pdf": [],
    });
    const f = view.stacks.find((s) => s.id.endsWith("f.jpg"));
    expect(f?.standings[0]).toEqual({ to: ANT, status: "blocked", why: ["no alt text"] });
    // Ticked, a file stands as any other that goes.
    tick(ANT, [join(d, "d.jpg")]);
    const taken = await scanFolder(scanner(), root, [root], {}, routes);
    expect(statuses(taken)["d.jpg"]).toEqual(["ready"]);
    expect(f?.day).toBe("2024-12-28");
    expect(view.stacks.find((x) => x.id.endsWith("h.jpg"))?.standings[0]?.why).toEqual([
      "no release for Alex",
    ]);
    expect(view.stacks.find((x) => x.id.endsWith("k.jpg"))?.standings[0]?.why).toEqual([
      "no release for Sam",
    ]);
    expect(view.stacks.find((s) => s.id.endsWith("b.jpg"))?.standings[0]?.why).toEqual([
      "re-edited",
    ]);
    expect(view.stacks.find((s) => s.id.endsWith("m.jpg"))?.standings[0]?.why).toEqual([
      "details changed",
    ]);
    expect(view.absent).toEqual([{ to: ANT, name: "g.jpg" }]);
    expect(view.stacks.find((x) => x.id.endsWith("IMG_9.CR3"))?.alone).toBe("a RAW with no export");
    expect(view.stacks.find((x) => x.id.endsWith("IMG_8.CR3"))?.standings).toEqual([
      {
        to: ANT,
        status: "blocked",
        why: ["needs an export from Lightroom (Sync never sends a RAW)"],
      },
    ]);

    // A draft item's pictures are drafts.
    writeRecord(ANT, {
      ...(readRecord(ANT) as NonNullable<ReturnType<typeof readRecord>>),
      draft: true,
    });
    expect(statuses(await scanFolder(scanner(), root, [root], {}, routes))["a.jpg"]).toEqual([
      "draft",
    ]);
  });

  test("a print file goes with its export, with its color; one alone is blocked", async () => {
    const d = join(scratch(), "2024-12 Antarctica");
    mkdirSync(d);
    const a = await profiled(d, "a.jpg", ADOBE_RGB);
    const print = await profiled(d, "a.tif", ADOBE_RGB);
    const lone = await profiled(d, "z.tif", ADOBE_RGB);
    tick(ANT, [lone]);
    const view = await scanFolder(scanner(), d, [d], {}, toAnt);
    const stack = view.stacks.find((s) => s.id === a);
    expect(stack?.files.map((f) => f.name)).toEqual(["a.jpg", "a.tif"]);
    expect(stack?.why).toEqual(["print file of the same name"]);
    expect([stack?.color, stack?.print]).toEqual([
      { profile: "Adobe RGB (1998)", bits: 8 },
      { file: print, profile: "Adobe RGB (1998)", bits: 16 },
    ]);
    const alone = view.stacks.find((s) => s.id === lone);
    expect(alone?.alone).toBe(TIFF_ALONE);
    expect(alone?.standings).toEqual([
      { to: ANT, status: "blocked", why: ["needs a JPEG export for the site"] },
    ]);
  });

  test("a picture held back from the site waits for alt text, then goes live", async () => {
    const d = join(scratch(), "2024-12 Antarctica");
    mkdirSync(d);
    await photo(
      d,
      "held.jpg",
      good("2024:12:28 09:00:00", { "XMP-iptcCore:AltTextAccessibility": "" }),
      {
        color: "#111111",
      },
    );
    await photo(d, "ready.jpg", good("2024:12:28 10:00:00"), { color: "#222222" });
    tickAll(ANT, d);
    await syncNow([d], { to: ANT, allowGaps: true });
    // Kept a draft by an older run, though it has alt text now.
    const record = readRecord(ANT) as NonNullable<ReturnType<typeof readRecord>>;
    writeRecord(ANT, {
      ...record,
      files: record.files.map((f) =>
        f.name === "ready.jpg" ? Object.assign({}, f, { draft: true }) : f,
      ),
    });
    const view = await scanFolder(scanner(), d, [d], {}, only(d, { item: ANT }));
    const of = (name: string) => view.stacks.find((x) => x.id.endsWith(name))?.standings[0];
    expect(of("held.jpg")).toEqual({ to: ANT, status: "blocked", why: ["no alt text"] });
    expect(of("ready.jpg")).toEqual({ to: ANT, status: "changed", why: ["details changed"] });
  });

  test("folders going to one album miss only what none of them has", async () => {
    const root = scratch();
    const [one, two] = [join(root, "one"), join(root, "two")];
    mkdirSync(one);
    mkdirSync(two);
    await photo(one, "a.jpg", good("2024:12:28 09:00:00"), { color: "#111111" });
    await photo(two, "b.jpg", good("2024:12:28 10:00:00"), { color: "#222222" });
    await photo(two, "gone.jpg", good("2024:12:28 11:00:00"), { color: "#333333" });
    tickAll(ANT, root);
    await syncNow([one, two], { to: ANT });
    rmSync(join(two, "gone.jpg"));
    const routes: Routes = (dir) => (dir === one || dir === two ? [{ item: ANT }] : []);
    const view = await scanFolder(scanner(), root, [root], {}, routes);
    expect(view.absent).toEqual([{ to: ANT, name: "gone.jpg" }]);
  });

  test("with a client gallery, by its gallery.json", async () => {
    const d = join(scratch(), "Lee party");
    mkdirSync(d);
    const routes = only(d, { item: LEE });
    await photo(d, "p1.jpg", good("2026:06:14 18:00:00"), { color: "#111111" });
    await photo(d, "p2.jpg", good("2026:06:14 19:00:00"), { color: "#222222" });
    await photo(d, "p3.jpg", good("2026:06:14 20:00:00"), { color: "#333333" });
    await photo(d, "p4.jpg", good("2026:06:14 21:00:00"), { color: "#444444" });
    tickAll(LEE, d);
    await syncNow([d], { routes });
    await photo(d, "p2.jpg", good("2026:06:14 19:00:00"), { color: "#aaaaaa" });
    await photo(d, "p3.jpg", good("2026:06:14 20:00:00", { "XMP-xmp:Rating": 1 }), {
      color: "#333333",
    });
    rmSync(join(d, "p4.jpg"));
    await photo(d, "p5.jpg", good("2026:06:14 22:00:00"), { color: "#555555" });
    await photo(d, "p6.jpg", good("2026:06:14 23:00:00", { "XMP-xmp:Rating": 1 }), {
      color: "#666666",
    });
    await photo(d, "p7.jpg", { "XMP-xmp:Rating": 5 }, { color: "#777777" });
    pdf(d, "menu.pdf");
    tick(
      LEE,
      ["p5.jpg", "p7.jpg"].map((f) => join(d, f)),
    );
    untick(LEE, [join(d, "p3.jpg")]);
    const view = await scanFolder(scanner(galleryReader(false)), d, [d], {}, routes);
    expect(statuses(view)).toEqual({
      "p1.jpg": ["client"],
      "p2.jpg": ["changed"],
      "p3.jpg": ["deselected"],
      "p5.jpg": ["ready"],
      "p6.jpg": ["not selected"],
      "p7.jpg": ["blocked"],
      "menu.pdf": [],
    });
    expect(view.absent).toEqual([{ to: LEE, name: "p4.jpg" }]);
    expect(view.stacks.find((x) => x.id.endsWith("p7.jpg"))?.standings[0]?.why).toEqual([
      "it has no capture time; set one first",
    ]);
    // A photo renamed in the folder is a change for Sync, not up to date.
    renameSync(join(d, "p1.jpg"), join(d, "party-1.jpg"));
    const renamed = await scanFolder(scanner(galleryReader(false)), d, [d], {}, routes);
    expect(renamed.stacks.find((x) => x.id.endsWith("party-1.jpg"))?.standings[0]).toEqual({
      to: LEE,
      status: "changed",
      why: ["renamed"],
    });
    // A gallery sent before ticking starts with every photo it has ticked, renamed ones too.
    rmSync(tickedDir(), { recursive: true });
    const first = await scanFolder(scanner(galleryReader(false)), d, [d], {}, routes);
    expect(statuses(first)).toMatchObject({ "party-1.jpg": ["changed"], "p3.jpg": ["client"] });
    expect(statuses(first)["p5.jpg"]).toEqual(["not selected"]);
  });

  test("tell what keeps them from being worked out", async () => {
    const d = scratch();
    await photo(d, "a.jpg", good("2024:12:28 09:00:00"));
    const failing = scanner(() => Promise.reject(new Error("no bucket")));
    const routes = only(d, { item: NEW }, { item: LEE });
    expect((await scanFolder(failing, d, [d], {}, routes)).problems).toEqual([
      `${NEW} has no record yet: make the item first`,
      `${LEE}: no bucket`,
    ]);
    // And which places, as the window says it of an album it couldn't check.
    expect((await scanFolder(failing, d, [d], {}, routes)).unchecked).toEqual([
      { to: NEW, reason: "it has no record yet", noRecord: true },
      { to: LEE, reason: "no bucket" },
    ]);
  });

  test("of an item the site has a file for, with nothing sent yet, as its first Sync", async () => {
    const d = scratch();
    await photo(d, "a.jpg", good("2024:12:28 09:00:00"));
    tickAll(ANT, d);
    const routes = only(d, { item: ANT });
    const view = await scanFolder(scanner(), d, [d], {}, routes);
    expect(view.problems).toEqual([]);
    expect(statuses(view)).toEqual({ "a.jpg": ["ready"] });
  });

  test("put the most urgent first", () => {
    expect(mostUrgent([standing("public"), standing("ready"), standing("missing")])?.status).toBe(
      "missing",
    );
    expect(mostUrgent([])).toBeUndefined();
    expect(groupOf("draft")).toBe("online");
  });
});

describe("reading a folder", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("checks only its own files: of a folder outside, just its pictures' other files", async () => {
    const root = scratch();
    const [exportsDir, originals] = ["exports", "originals"].map((n) => join(root, n)) as [
      string,
      string,
    ];
    for (const dir of [exportsDir, originals]) mkdirSync(dir);
    await photo(exportsDir, "IMG_1.jpg", { "ExifIFD:DateTimeOriginal": "2024:12:28 09:00:00" });
    raw(originals, "IMG_1.CR3", { "ExifIFD:DateTimeOriginal": "2024:12:28 09:00:00" });
    // Another album's pictures, in the folder the RAW is in.
    await photo(originals, "other.jpg", { "ExifIFD:DateTimeOriginal": "2024:12:29 09:00:00" });
    await photo(originals, "more.jpg", { "ExifIFD:DateTimeOriginal": "2024:12:30 09:00:00" });
    const checked: string[] = [];
    const view = await scanFolder(
      {
        ...scanner(),
        // Asked of each picture as it is checked.
        hdr: (file) => {
          checked.push(file);
          return Promise.resolve(false);
        },
      },
      exportsDir,
      [exportsDir, originals],
    );
    expect(view.stacks.map((st) => st.files.map((f) => f.name))).toEqual([
      ["IMG_1.jpg", "../originals/IMG_1.CR3"],
    ]);
    expect(checked.map((f) => basename(f))).toEqual(["IMG_1.jpg"]);
  });

  test("stacks a RAW with its export across subfolders, and lists what it couldn't read", async () => {
    const root = scratch();
    mkdirSync(join(root, "originals"));
    mkdirSync(join(root, "exports"));
    raw(join(root, "originals"), "IMG_1.CR3", {
      "ExifIFD:DateTimeOriginal": "2024:12:28 09:00:00",
    });
    await photo(join(root, "exports"), "IMG_1.jpg", {
      "ExifIFD:DateTimeOriginal": "2024:12:28 09:00:00",
    });
    await photo(root, "late.jpg");
    writeFileSync(join(root, "broken.jpg"), "not a picture");
    const real = tool.json.bind(tool);
    const spy = vi
      .spyOn(tool, "json")
      .mockImplementation(async (args) =>
        (await real<Record<string, unknown>>(args)).filter(
          (r) => !String(r["SourceFile"]).endsWith("broken.jpg"),
        ),
      );
    try {
      const seen: [number, number, string][] = [];
      const view = await scanFolder(scanner(), root, [root], {
        progress: (d, t, l) => seen.push([d, t, l]),
      });
      expect(view.stacks.map((s) => s.files.map((f) => f.name))).toEqual([
        ["exports/IMG_1.jpg", "originals/IMG_1.CR3"],
        ["late.jpg"],
      ]);
      expect(view.stacks[0]?.why).toEqual(
        ["RAW original of the same name"].map((w) =>
          expect.stringContaining(w.split(" ")[0] as string),
        ),
      );
      expect(view.kept).toEqual(["broken.jpg: exiftool could not read it"]);
      // Progress in files: the library's 4 read, then the 4 of the folder shown checked, folder
      // by folder; it only goes forward, and ends full.
      expect(new Set(seen.map(([, t]) => t))).toEqual(new Set([8]));
      expect(seen.map(([d]) => d)).toEqual(seen.map(([d]) => d).toSorted((a, b) => a - b));
      expect(seen.at(-1)?.[0]).toBe(8);
      expect(seen[0]?.[2]).toBe("Reading files");
      expect(new Set(seen.map(([, , l]) => l))).toEqual(
        new Set([
          "Reading files",
          "Checking exports",
          "Checking originals",
          `Checking ${root.split("/").at(-1) as string}`,
        ]),
      );
      // Read once, the library answers from its cache: the bar is the folder's own 4 to check,
      // and the read takes no part of it.
      const again: [number, number, string][] = [];
      await scanFolder(scanner(), root, [root], {
        progress: (d, t, l) => again.push([d, t, l]),
      });
      expect(new Set(again.map(([, t]) => t))).toEqual(new Set([4]));
      expect(again.filter(([, , l]) => l === "Reading files").every(([d]) => d === 0)).toBe(true);
      expect(again.at(-1)?.[0]).toBe(4);
    } finally {
      spy.mockRestore();
    }
  });

  test("pairs with originals in another library folder, and tells what's alone", async () => {
    const exports = scratch();
    const originals = scratch();
    const lr = { "XMP-xmp:CreatorTool": "Adobe Photoshop Lightroom Classic 15.1 (Macintosh)" };
    await photo(exports, "IMG_1.jpg", { "ExifIFD:DateTimeOriginal": "2024:12:28 09:00:00", ...lr });
    await photo(exports, "IMG_2.jpg", { "ExifIFD:DateTimeOriginal": "2024:12:28 10:00:00", ...lr });
    await photo(exports, "phone.jpg", { "ExifIFD:DateTimeOriginal": "2024:12:28 11:00:00" });
    raw(originals, "IMG_1.CR3", { "ExifIFD:DateTimeOriginal": "2024:12:28 09:00:00" });
    raw(originals, "IMG_3.CR3", { "ExifIFD:DateTimeOriginal": "2024:12:28 12:00:00" });
    const view = await scanFolder(scanner(), exports, [
      exports,
      originals,
      join(originals, "gone"),
    ]);
    expect(view.stacks.map((s) => [s.files.map((f) => f.name), s.alone])).toEqual([
      [["IMG_1.jpg", join("..", originals.split("/").at(-1) as string, "IMG_1.CR3")], undefined],
      [["IMG_2.jpg"], "an export with no original"],
      [["phone.jpg"], undefined],
    ]);
    expect(view.problems).toEqual(["IMG_2.jpg: an export with no original"]);
  });

  test("shows a 360 camera's own film as needing an export, and leaves its preview out", async () => {
    const root = scratch();
    await photo(root, "a.jpg", { "ExifIFD:DateTimeOriginal": "2024:12:28 09:00:00" });
    writeFileSync(join(root, "VID_1.insv"), "360 film");
    writeFileSync(join(root, "LRV_1.lrv"), "preview");
    tickAll(ANT, root);
    const view = await scanFolder(scanner(), root, [root], {}, toAnt);
    expect(view.stacks.map((s) => s.files.map((f) => [f.name, f.kind]))).toEqual([
      [["a.jpg", "image"]],
      [["VID_1.insv", "source"]],
    ]);
    expect(view.stacks[1]).toMatchObject({
      alone: "needs an export (360 camera file)",
      standings: [{ to: ANT, status: "blocked", why: ["needs an export (360 camera file)"] }],
    });
    expect(view.kept).toEqual([]);
    expect(view.problems).toContain("VID_1.insv: needs an export (360 camera file)");
  });

  test("a record that can't be read leaves its camera files ticked nowhere, and reads on", async () => {
    const d = scratch();
    raw(d, "IMG_1.CR3", { "ExifIFD:DateTimeOriginal": "2024:12:29 07:00:00" });
    mkdirSync(dirname(recordPath(ANT)), { recursive: true });
    writeFileSync(recordPath(ANT), "kind: album\nfiles: [{ n: 1 }]\n");
    const view = await scanFolder(scanner(), d, [d], {}, only(d, { item: ANT }));
    expect(view.stacks[0]?.standings).toEqual([{ to: ANT, status: "not selected" }]);
  });

  test("a file not ticked needs no export: it isn't blocked or a problem", async () => {
    const root = scratch();
    mkdirSync(join(root, "RAW"));
    raw(join(root, "RAW"), "IMG_1.CR3", { "ExifIFD:DateTimeOriginal": "2024:12:28 07:00:00" });
    raw(root, "IMG_2.CR3", { "ExifIFD:DateTimeOriginal": "2024:12:28 08:00:00" });
    writeFileSync(join(root, "VID_1.insv"), "360 film");
    const view = await scanFolder(scanner(), root, [root], {}, toAnt);
    expect(statuses(view)).toEqual({
      "IMG_2.CR3": ["not selected"],
      "RAW/IMG_1.CR3": ["not selected"],
      "VID_1.insv": ["not selected"],
    });
    expect(view.problems).toEqual([]);
    // Ticked, it is blocked there until it has an export.
    tickAll(ANT, root);
    const taken = await scanFolder(scanner(), root, [root], {}, toAnt);
    expect(statuses(taken)).toEqual({
      "IMG_2.CR3": ["blocked"],
      "RAW/IMG_1.CR3": ["blocked"],
      "VID_1.insv": ["blocked"],
    });
  });

  test("puts a 360 camera's own file with its export of the same name", async () => {
    const root = scratch();
    await photo(root, "PIC_2.jpg", { "ExifIFD:DateTimeOriginal": "2024:12:28 09:00:00" });
    writeFileSync(join(root, "PIC_2.insp"), "360 photo");
    writeFileSync(join(root, "GS010.360"), "GoPro Max film");
    tickAll(ANT, root);
    const view = await scanFolder(scanner(), root, [root], {}, toAnt);
    expect(view.stacks.map((s) => s.files.map((f) => [f.name, f.kind]))).toEqual([
      [
        ["PIC_2.jpg", "image"],
        ["PIC_2.insp", "source"],
      ],
      [["GS010.360", "source"]],
    ]);
    expect(view.stacks[0]?.why).toEqual([SOURCE_OF_EXPORT]);
    expect(view.stacks[0]?.alone).toBeUndefined();
    expect(view.problems).toEqual(["GS010.360: needs an export (360 camera file)"]);
  });

  test("names each stack's camera and what its RAW's sidecar and export disagree on", async () => {
    const root = scratch();
    const when = { "ExifIFD:DateTimeOriginal": "2024:12:28 09:00:00" };
    raw(root, "IMG_0001.CR3", { ...CAMERA, ...when });
    sidecar(root, "IMG_0001.xmp");
    await photo(root, "IMG_0001.jpg", {
      ...when,
      "XMP-lr:HierarchicalSubject": ["What|Animals|Seal"],
      "XMP-xmp:Rating": 4,
    });
    raw(root, "IMG_0002.CR3", { "IFD0:Make": "Canon", "IFD0:Model": "Canon EOS R5", ...at(10) });
    await photo(root, "phone.jpg", {
      "IFD0:Make": "Apple",
      "IFD0:Model": "iPhone 17 Pro",
      ...at(11),
    });
    await photo(root, "plain.jpg", at(12));
    const view = await scanFolder(scanner(), root, [root]);
    expect(view.stacks.map((s) => [s.id.split("/").at(-1), s.camera, s.disagree])).toEqual([
      ["IMG_0001.jpg", "Canon EOS R8 #9012", ["what"]],
      ["IMG_0002.CR3", "Canon EOS R5", undefined],
      ["phone.jpg", "Apple iPhone 17 Pro", undefined],
      ["plain.jpg", undefined, undefined],
    ]);
  });

  test("links gear to Toolkit, offers faces as Who tags, and finds duplicates", async () => {
    const root = scratch();
    const other = scratch();
    await photo(root, "a.jpg", {
      ...CAMERA,
      "ExifIFD:LensModel": "RF24-105mm F4 L IS USM",
      "XMP-lr:HierarchicalSubject": ["Who|Family|Ana"],
      "XMP-mwg-rs:RegionInfo":
        "{RegionList=[{Type=Face},{Name=Ana,Type=Face},{Name=Ben,Type=Face},{Name=Rex,Type=Pet},{Name=Ben,Type=Face},{Name=Zoe}]}",
      ...at(9),
    });
    await photo(
      root,
      "b.jpg",
      { "IFD0:Make": "Odd", "IFD0:Model": "Odd Cam 1", ...at(10) },
      { color: "#111111" },
    );
    await photo(root, "c.jpg", at(11), { color: "#111111" });
    await photo(other, "d.jpg", at(12), { color: "#111111" });
    await photo(other, "e.jpg", at(13), { color: "#222222" });
    await photo(other, "f.jpg", at(14), { color: "#222222" });
    const view = await scanFolder(scanner(), root, [root, other]);
    const [a, b, c] = view.stacks;
    expect(a?.gear).toEqual([
      {
        kind: "camera",
        name: "EOS R8",
        href: expect.stringMatching(/^https:\/\/markurtz\.com\/toolkit\/#.+-eos-r8$/),
      },
      expect.objectContaining({ kind: "lens" }),
    ]);
    expect(b?.gear).toEqual([{ kind: "camera", name: "Odd Cam 1" }]);
    expect(c?.gear).toBeUndefined();
    // Each stack keeps its leader's shape, for the views to lay out before a thumbnail loads.
    expect([c?.width, c?.height]).toEqual([48, 32]);
    // A region with no name shifts nothing, and one with no type is a face.
    expect(a?.faces).toEqual(["Ben", "Zoe"]);
    expect(b?.faces).toBeUndefined();
    // Only the folders the shown pictures are in are read, so d.jpg, elsewhere, isn't matched.
    expect(view.duplicates.map((d) => d.files.map((f) => f.split("/").at(-1)))).toEqual([
      ["b.jpg", "c.jpg"],
    ]);
  });

  test("stops when asked", async () => {
    const root = scratch();
    await photo(root, "a.jpg");
    const stop = new AbortController();
    stop.abort(new Error("stopped"));
    await expect(scanFolder(scanner(), root, [root], { signal: stop.signal })).rejects.toThrow(
      "stopped",
    );
  });
});
