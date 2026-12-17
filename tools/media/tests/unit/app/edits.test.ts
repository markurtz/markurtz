// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The app's writes: previewed, written by the preview's id, logged and undone; the fixer's
// guesses; tag changes across the library; the library's tags and people.
import { appendFileSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CACHE_DIR, CachedExifTool, Caches } from "../../../src/app/cache.ts";
import { editsOf, KEEP_PREVIEWS } from "../../../src/app/edits.ts";
import { Jobs } from "../../../src/app/jobs.ts";
import { LOG_FILE, logWrite, markUndone, readLog, undoable } from "../../../src/app/log.ts";
import { appOf, type AppContext, KEY_COOKIE } from "../../../src/app/server.ts";
import { galleryReader } from "../../../src/app/status.ts";
import { changeOf, changeTitle, tagEdits, tagsOf } from "../../../src/app/tags.ts";
import { noFacts } from "../../../src/meta/facts.ts";
import { Gazetteer } from "../../../src/meta/places.ts";
import { InputError } from "../../../src/shared/job.ts";
import { probe } from "../../../src/sync/make/video.ts";
import { CAMERA, pdf, photo, scratch, tagsOf as fileTags } from "../../helpers/media.ts";
import { imageEntry, putRecord, siteCopy } from "../../helpers/site.ts";

const KEY = "launch-key";
const PORT = 5198;
const caches = new Caches();
const tool = new CachedExifTool(caches);

let lib = "";
let env = "";
let site = "";
let ctx: AppContext;
let app: ReturnType<typeof appOf>;

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MEDIA_SITE", site);
  vi.stubEnv("MEDIA_DRIVER", "");
  vi.stubEnv("MEDIA_CLIENT_DIR", scratch());
  vi.stubEnv("CI", "");
  const d = scratch();
  lib = join(d, "pics");
  mkdirSync(join(lib, "trip"), { recursive: true });
  env = join(d, ".env");
  writeFileSync(env, `MEDIA_LIBRARY="${lib}"\n`);
  ctx = {
    key: KEY,
    port: PORT,
    mode: { dev: false },
    envFile: env,
    jobs: new Jobs(),
    scanner: { tool, places: new Gazetteer(tool), probe, gallery: galleryReader(false) },
  };
  // One app for a test, as one launch: it keeps its previews.
  app = appOf(ctx);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await tool.close();
  caches.close();
});

/** Asks the app as the page does; returns its status and answer. */
const ask = async (path: string, body?: unknown): Promise<{ status: number; json: any }> => {
  const res = await app.request(path, {
    method: body === undefined ? "GET" : "POST",
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    headers: {
      host: `127.0.0.1:${PORT}`,
      cookie: `${KEY_COOKIE}=${KEY}`,
      "content-type": "application/json",
    },
  });
  return { status: res.status, json: await res.json() };
};

/** Two pictures in the library's trip folder. */
const pictures = async (): Promise<[string, string]> => [
  await photo(
    join(lib, "trip"),
    "IMG_0001.jpg",
    {
      ...CAMERA,
      "ExifIFD:DateTimeOriginal": "2024:12:24 10:00:00",
      "ExifIFD:OffsetTimeOriginal": "-03:00",
      "XMP-dc:Title": "Old",
      "XMP-lr:HierarchicalSubject": ["Who|Ana", "Who|Pets|Rex", "What|Animals|Seals|Harbor"],
    },
    { color: "#101010" },
  ),
  await photo(
    join(lib, "trip"),
    "IMG_0002.jpg",
    {
      ...CAMERA,
      "ExifIFD:DateTimeOriginal": "2024:12:24 11:00:00",
      "XMP-lr:HierarchicalSubject": ["Who|Ana", "Who|Ben", "What|Animals|Seals"],
      "XMP-plus:ModelReleaseStatus#": "MR-UMR",
    },
    { color: "#202020" },
  ),
];

describe("edits", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("previews, writes by the preview's id, logs, and undoes", async () => {
    const [a] = await pictures();
    const preview = await ask("/api/edits", {
      title: "Words",
      edits: [{ files: [a], set: { title: "New", alt: "Seals" } }],
    });
    expect(preview.status).toBe(200);
    expect(preview.json.changes.map((c: { field: string; to: string }) => [c.field, c.to])).toEqual(
      [
        ["title", "New"],
        ["alt", "Seals"],
      ],
    );
    expect(preview.json.changes[0].key).toContain("title");
    // An edit is written whole; only the fixer's guesses are chosen among.
    expect(preview.json.choose).toBe(false);
    const done = await ask(`/api/previews/${preview.json.id}/write`, {});
    expect(done.json).toMatchObject({ written: 1, failed: [], lightroom: [join(lib, "trip")] });
    expect(fileTags(a, "-XMP-dc:Title")["XMP-dc:Title"]).toBe("New");
    // A preview is written once.
    expect((await ask(`/api/previews/${preview.json.id}/write`, {})).json.error).toBe(
      "that preview is gone: preview it again",
    );

    const log = await ask("/api/log");
    expect(log.json).toEqual([
      expect.objectContaining({ id: done.json.log, title: "Words", files: 1 }),
    ]);
    expect(log.json[0]).not.toHaveProperty("undo");
    const undone = await ask(`/api/log/${done.json.log}/undo`, {});
    expect(undone.json.written).toBe(1);
    expect(fileTags(a, "-XMP-dc:Title")["XMP-dc:Title"]).toBe("Old");
    expect((await ask("/api/log")).json.map((e: { title: string }) => e.title)).toEqual([
      "Undo: Words",
      "Words",
    ]);
    expect((await ask(`/api/log/${done.json.log}/undo`, {})).json.error).toBe(
      "Words was undone already",
    );
    expect((await ask("/api/log/nope/undo", {})).status).toBe(400);
    // A write that changes nothing isn't logged.
    const same = await ask("/api/edits", {
      title: "Same",
      edits: [{ files: [a], set: { title: "Old" } }],
    });
    expect(same.json.changes).toEqual([]);
    expect((await ask(`/api/previews/${same.json.id}/write`, {})).json).not.toHaveProperty("log");
  });

  test("refuses files outside the library, and bad values", async () => {
    const [a] = await pictures();
    expect(
      (await ask("/api/edits", { title: "X", edits: [{ files: ["/etc/hosts"] }] })).json.error,
    ).toContain("is not in the library");
    expect(
      (await ask("/api/edits", { title: "X", edits: [{ files: [a], set: { rating: "9" } }] })).json
        .error,
    ).toContain('rating "9" is not 0 to 5 stars');
    expect((await ask("/api/edits", { title: "X", edits: [] })).status).toBe(400);
  });

  test("keeps the newest previews only", async () => {
    const [a] = await pictures();
    // Previews are numbered as they are kept, and the lowest number goes first.
    const ids = (
      await Promise.all(
        Array.from({ length: KEEP_PREVIEWS + 1 }, (_, i) =>
          ask("/api/edits", { title: "T", edits: [{ files: [a], set: { alt: `${i}` } }] }),
        ),
      )
    )
      .map((r) => Number(r.json.id))
      .toSorted((x, y) => x - y);
    expect((await ask(`/api/previews/${ids[0]}/write`, {})).status).toBe(400);
    expect((await ask(`/api/previews/${ids.at(-1)}/write`, {})).json.written).toBe(1);
  });
});

describe("the fixer", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("previews guesses, writes only those accepted, and refuses files changed since", async () => {
    const [a, b] = await pictures();
    const fix = { files: [a, b], only: ["times"], shift: "+1h" };
    const preview = await ask("/api/fixes", { title: "Times", fix });
    expect(preview.json.choose).toBe(true);
    const changes = preview.json.changes as { file: string; field: string; key: string }[];
    expect(changes.map((c) => [c.file, c.field])).toEqual([
      [a, "taken"],
      [b, "taken"],
    ]);
    expect((await ask(`/api/previews/${preview.json.id}/write`, { accept: [] })).json.error).toBe(
      "accept a change to write",
    );
    const again = await ask("/api/fixes", { title: "Times", fix });
    const done = await ask(`/api/previews/${again.json.id}/write`, {
      accept: [again.json.changes[0].key],
    });
    expect(done.json.written).toBe(1);
    expect(fileTags(a, "-ExifIFD:DateTimeOriginal")["ExifIFD:DateTimeOriginal"]).toBe(
      "2024:12:24 11:00:00",
    );
    expect(fileTags(b, "-ExifIFD:DateTimeOriginal")["ExifIFD:DateTimeOriginal"]).toBe(
      "2024:12:24 11:00:00",
    );

    const stale = await ask("/api/fixes", { title: "Times", fix });
    utimesSync(b, new Date(), new Date(Date.now() + 60_000));
    expect((await ask(`/api/previews/${stale.json.id}/write`, {})).json.error).toBe(
      `changed since the preview, so nothing was written: ${b}`,
    );
  });

  test("the edits accepted changes make: blanks clear, other fields stay out", () => {
    const changes = [
      { file: "a.jpg", field: "zone", from: "", to: "-03:00" },
      { file: "a.jpg", field: "town", from: "Ushuaia", to: "" },
      { file: "b.jpg", field: "Orientation", from: "", to: "1" },
      { file: "c.jpg", field: "alt", from: "", to: "C" },
    ];
    const keys = ["k1", "k2", "k3", "k4"];
    expect(editsOf(changes, ["k1", "k2", "k3"], keys)).toEqual([
      { files: ["a.jpg"], set: { zone: "-03:00" }, clear: ["town"] },
    ]);
    expect(editsOf(changes, ["k2"], keys)).toEqual([{ files: ["a.jpg"], clear: ["town"] }]);
  });

  test("finds towns", async () => {
    expect((await ask("/api/towns?q=Ushuaia")).json.town).toMatchObject({ town: "Ushuaia" });
    expect((await ask("/api/towns?q=Nowhereville,ZZ")).json).toEqual({ town: null });
    expect((await ask("/api/towns?q=")).status).toBe(400);
  });
});

describe("tags", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("counts every level, and the people's releases", async () => {
    const [a] = await pictures();
    const tags = (await ask("/api/tags")).json;
    expect(tags.what).toEqual([
      { tag: "Animals", pictures: 2 },
      { tag: "Animals|Seals", pictures: 2 },
      { tag: "Animals|Seals|Harbor", pictures: 1 },
    ]);
    expect(tags.who.map((t: { tag: string }) => t.tag)).toEqual(["Ana", "Ben", "Pets", "Pets|Rex"]);
    expect(tags.people).toEqual([
      { who: "Ana", pictures: 2, released: 1, blocked: [a] },
      { who: "Ben", pictures: 1, released: 1, blocked: [] },
    ]);
    // A PDF is a picture of its own.
    pdf(join(lib, "trip"), "notes.pdf", { "XMP-lr:HierarchicalSubject": "What|Animals" });
    expect((await ask("/api/tags")).json.what[0]).toEqual({ tag: "Animals", pictures: 3 });
  });

  test("renames a level in every picture and in the records", async () => {
    const [a, b] = await pictures();
    putRecord(site, "studio/albums/antarctica", {
      kind: "album",
      next: 2,
      files: [imageEntry(1, { tags: { what: ["Animals|Seals"] } })],
      runs: [],
    });
    const preview = await ask("/api/tags/change", {
      verb: "rename",
      tags: ["what|Animals|Seals"],
      into: "Seal",
    });
    expect(preview.json.title).toBe("Rename what|Animals|Seals into what|Animals|Seal");
    expect(preview.json.records).toEqual({ files: 1, items: ["studio/albums/antarctica"] });
    expect(new Set(preview.json.changes.map((c: { file: string }) => c.file))).toEqual(
      new Set([a, b]),
    );
    expect((await ask(`/api/previews/${preview.json.id}/write`, {})).json.written).toBe(2);
    expect(fileTags(a, "-XMP-lr:HierarchicalSubject")["XMP-lr:HierarchicalSubject"]).toContain(
      "What|Animals|Seal|Harbor",
    );
    expect((await ask("/api/tags")).json.what.map((t: { tag: string }) => t.tag)).toContain(
      "Animals|Seal",
    );
    // A tag only the files have changes in the files alone.
    const retire = await ask("/api/tags/change", { verb: "retire", tags: ["who|Pets"] });
    expect(retire.json).not.toHaveProperty("records");
    expect((await ask(`/api/previews/${retire.json.id}/write`, {})).json.written).toBe(1);
    expect((await ask("/api/tags/change", { verb: "merge", tags: ["what|x"] })).json.error).toBe(
      "say what the tags go into",
    );
    // The records' own refusals stand.
    putRecord(site, "studio/albums/antarctica", {
      kind: "album",
      next: 3,
      files: [
        imageEntry(1, { tags: { what: ["Animals|Seal"] } }),
        imageEntry(2, { tags: { what: ["Ice"] } }),
      ],
      runs: [],
    });
    expect(
      (await ask("/api/tags/change", { verb: "rename", tags: ["what|Ice"], into: "Animals|Seal" }))
        .json.error,
    ).toBe("what|Animals|Seal is a tag already: merge the two instead");
    const merge = await ask("/api/tags/change", {
      verb: "merge",
      tags: ["what|Ice"],
      into: "Animals|Seal",
    });
    expect(merge.json.records).toEqual({ files: 1, items: ["studio/albums/antarctica"] });
  });

  test("a change's tags, checked", () => {
    expect(() => changeOf({ verb: "retire", tags: [] })).toThrow("name the tags to retire");
    expect(() => changeOf({ verb: "merge", tags: ["what|a", "who|b"], into: "c" })).toThrow(
      "merge tags from one group at a time",
    );
    expect(() => changeOf({ verb: "rename", tags: ["what|a"] })).toThrow(
      "say what the tags become",
    );
    expect(() => changeOf({ verb: "merge", tags: ["what|a"], into: "who|b" })).toThrow(
      "a merge keeps tags in their group",
    );
    expect(changeOf({ verb: "merge", tags: ["a", "b"], into: "c" })).toEqual({
      from: [
        { group: "what", name: "a" },
        { group: "what", name: "b" },
      ],
      into: { group: "what", name: "c" },
    });
    expect(changeTitle({ verb: "retire", tags: ["scene|Old"] })).toBe("Retire scene|Old");
    const facts = { ...noFacts(), what: ["a", "Keep"] };
    expect(
      tagEdits(
        [
          { files: ["1.jpg"], facts },
          { files: ["2.jpg"], facts: { ...noFacts(), what: ["a"] } },
        ],
        { verb: "retire", tags: ["a"] },
      ),
    ).toEqual([
      { files: ["1.jpg"], set: { what: "Keep" } },
      { files: ["2.jpg"], clear: ["what"] },
    ]);
    expect(
      tagsOf([{ files: ["k.jpg"], facts: { ...noFacts(), keywords: ["Snow", "snow"] } }]).keywords,
    ).toEqual([{ tag: "Snow", pictures: 1 }]);
  });
});

describe("the job log", { tags: ["sanity"] }, () => {
  test("keeps writes in their library folder, skips a line cut short, and marks undos", () => {
    const d = scratch();
    const folders = [join(d, "a"), join(d, "b"), join(d, "none")];
    expect(logWrite(folders, { title: "None", files: 0, undo: [] })).toBeUndefined();
    expect(
      logWrite(folders, { title: "Away", files: 1, undo: [{ files: [join(d, "c", "x.jpg")] }] }),
    ).toBeUndefined();
    const at = new Date("2026-12-17T10:00:00Z");
    const one = logWrite(
      folders,
      { title: "One", files: 1, undo: [{ files: [join(d, "a", "x.jpg")] }] },
      at,
    );
    const two = logWrite(
      folders,
      { title: "Two", files: 1, undo: [{ files: [join(d, "b", "y.jpg")] }] },
      at,
    );
    appendFileSync(join(d, "b", CACHE_DIR, LOG_FILE), '{"id": "cut sho');
    expect(readLog(folders).map((e) => e.title)).toEqual(["Two", "One"]);
    markUndone(folders, one?.id as string, two?.id as string);
    expect(() => undoable(folders, one?.id as string)).toThrow(InputError);
    expect(undoable(folders, two?.id as string).title).toBe("Two");
  });
});
