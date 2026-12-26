// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The app's writes: previewed, written by the preview's id, logged and undone; tag changes across
// the library; the library's tags and people.
import { appendFileSync, mkdirSync, readdirSync, utimesSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CachedExifTool, Caches } from "../../../src/app/cache.ts";
import { undoNow } from "../../../src/app/edits.ts";
import { KEEP_PREVIEWS } from "../../../src/app/previews.ts";
import { EMPTY, saveLocal } from "../../../src/app/albums/local.ts";
import { Jobs } from "../../../src/app/jobs.ts";
import { appOf, type AppContext, KEY_COOKIE } from "../../../src/app/server.ts";
import { galleryReader } from "../../../src/app/status.ts";
import { changeOf, changeTitle, tagEdits, tagsOf } from "../../../src/app/tags.ts";
import { noFacts } from "../../../src/meta/facts.ts";
import { Gazetteer } from "../../../src/meta/places.ts";
import { followDev } from "../../../src/shared/dev.ts";
import { probe } from "../../../src/sync/make/video.ts";
import { CAMERA, pdf, photo, scratch, tagsOf as fileTags } from "../../helpers/media.ts";
import { imageEntry, putRecord, siteCopy } from "../../helpers/site.ts";

/** An album the whole test library is attached to, so the app reads it. */
const WHOLE = "studio/albums/library";

const KEY = "launch-key";
const PORT = 5198;
const caches = new Caches();
const tool = new CachedExifTool(caches);

let lib = "";
let local = "";
let site = "";
let ctx: AppContext;
let app: ReturnType<typeof appOf>;

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MANAGE_SITE", site);
  vi.stubEnv("MANAGE_DRIVER", "");
  vi.stubEnv("MANAGE_CLIENT_DIR", scratch());
  vi.stubEnv("CI", "");
  const d = scratch();
  lib = join(d, "pics");
  mkdirSync(join(lib, "trip"), { recursive: true });
  local = join(d, "settings.yaml");
  saveLocal({ ...EMPTY, albums: { [WHOLE]: [{ path: lib }] } }, local);
  ctx = {
    key: KEY,
    port: PORT,
    mode: { dev: false },
    localFile: local,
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

/** A preview's new values by field. */
const to = (r: { json: { changes: { field: string; to: string }[] } }) =>
  Object.fromEntries(r.json.changes.map((c) => [c.field, c.to]));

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

    const log = await ask(`/api/history?album=${encodeURIComponent(WHOLE)}`);
    expect(log.json).toEqual([
      expect.objectContaining({ id: done.json.log, title: "Words", files: 1 }),
    ]);
    expect(log.json[0]).not.toHaveProperty("undo");
    expect(log.json[0]).not.toHaveProperty("wrote");
    // An undo is previewed like any write, then written by its id.
    const back = await ask(`/api/log/${done.json.log}/undo`, {});
    expect(back.json.title).toBe("Undo: Words");
    expect(back.json.changes.map((c: { field: string; to: string }) => [c.field, c.to])).toEqual([
      ["alt", ""],
      ["title", "Old"],
    ]);
    expect(back.json.held).toEqual([]);
    expect(fileTags(a, "-XMP-dc:Title")["XMP-dc:Title"]).toBe("New");
    const undone = await ask(`/api/previews/${back.json.id}/write`, {});
    expect(undone.json.written).toBe(1);
    expect(fileTags(a, "-XMP-dc:Title")["XMP-dc:Title"]).toBe("Old");
    expect(
      (await ask(`/api/history?album=${encodeURIComponent(WHOLE)}`)).json.map(
        (e: { title: string }) => e.title,
      ),
    ).toEqual(["Undo: Words", "Words"]);
    expect((await ask(`/api/log/${done.json.log}/undo`, {})).json.error).toBe(
      "Words was undone already",
    );
    expect((await ask("/api/log/nope/undo", {})).status).toBe(400);
    // A field changed after a write stays when that write is undone.
    const words = await ask("/api/edits", {
      title: "Words again",
      edits: [{ files: [a], set: { title: "Newer", alt: "Seals" } }],
    });
    const wrote = await ask(`/api/previews/${words.json.id}/write`, {});
    const later = await ask("/api/edits", {
      title: "Title",
      edits: [{ files: [a], set: { title: "Newest" } }],
    });
    await ask(`/api/previews/${later.json.id}/write`, {});
    const careful = await ask(`/api/log/${wrote.json.log}/undo`, {});
    expect(careful.json.held).toEqual([{ file: a, field: "title" }]);
    expect(careful.json.changes.map((c: { field: string }) => c.field)).toEqual(["alt"]);
    await ask(`/api/previews/${careful.json.id}/write`, {});
    expect(fileTags(a, "-XMP-dc:Title")["XMP-dc:Title"]).toBe("Newest");
    // A write that changes nothing isn't logged.
    const same = await ask("/api/edits", {
      title: "Same",
      edits: [{ files: [a], set: { title: "Newest" } }],
    });
    expect(same.json.changes).toEqual([]);
    expect((await ask(`/api/previews/${same.json.id}/write`, {})).json).not.toHaveProperty("log");
  });

  test("a file changed since its preview: nothing is written and History lists nothing", async () => {
    const [a] = await pictures();
    const preview = await ask("/api/edits", {
      title: "Late",
      edits: [{ files: [a], set: { alt: "Late" } }],
    });
    appendFileSync(a as string, "\n");
    const done = await ask(`/api/previews/${preview.json.id}/write`, {});
    expect([done.status, done.json.error]).toEqual([
      400,
      expect.stringMatching(/^changed since the preview/),
    ]);
    expect((await ask(`/api/history?album=${encodeURIComponent(WHOLE)}`)).json).toEqual([]);
    expect(
      readdirSync(join(dirname(local), "history")).filter((f) => f.startsWith("writing-")),
    ).toEqual([]);
  });

  test("writes a preview once, even asked twice at once", async () => {
    const [a] = await pictures();
    const preview = await ask("/api/edits", {
      title: "Twice",
      edits: [{ files: [a], set: { alt: "Twice" } }],
    });
    const both = await Promise.all([
      ask(`/api/previews/${preview.json.id}/write`, {}),
      ask(`/api/previews/${preview.json.id}/write`, {}),
    ]);
    expect(both.map((r) => r.status).toSorted()).toEqual([200, 400]);
    expect((await ask(`/api/history?album=${encodeURIComponent(WHOLE)}`)).json).toHaveLength(1);
  });

  test("names the place a picture moves to, or takes the old names away", async () => {
    const [a] = await pictures();
    const ushuaia = await ask("/api/edits", {
      title: "Place",
      edits: [{ files: [a], set: { lat: "-54.8019", lon: "-68.303" } }],
    });
    expect(to(ushuaia)).toMatchObject({ town: "Ushuaia", country: "Argentina", countryCode: "AR" });
    await ask(`/api/previews/${ushuaia.json.id}/write`, {});
    // Out at sea, past every town and region, the names go.
    const sea = await ask("/api/edits", {
      title: "Place",
      edits: [{ files: [a], set: { lat: "-60", lon: "-140" } }],
    });
    expect(to(sea)).toMatchObject({ town: "", country: "", countryCode: "" });
    // A town given is kept as given.
    const named = await ask("/api/edits", {
      title: "Place",
      edits: [{ files: [a], set: { lat: "-60", lon: "-140", town: "Sea" } }],
    });
    expect(to(named)).toEqual({ lat: "-60", lon: "-140", town: "Sea" });
    // With no lat yet, a lon alone names nothing.
    const [, b] = await pictures();
    const half = await ask("/api/edits", {
      title: "Place",
      edits: [{ files: [b], set: { lon: "1" } }],
    });
    expect(to(half)).toEqual({ lon: "1" });
  });

  test("an undo puts a place back as it was, naming nothing new", async () => {
    const [a] = await pictures();
    const unnamed = await ask("/api/edits", {
      title: "Place",
      edits: [
        {
          files: [a],
          set: { lat: "-54.8019", lon: "-68.303" },
          clear: ["town", "state", "country", "countryCode"],
        },
      ],
    });
    await ask(`/api/previews/${unnamed.json.id}/write`, {});
    const sea = await ask("/api/edits", {
      title: "Sea",
      edits: [{ files: [a], set: { lat: "-60", lon: "-140" } }],
    });
    const moved = await ask(`/api/previews/${sea.json.id}/write`, {});
    const undo = await ask(`/api/log/${moved.json.log}/undo`, {});
    expect(to(undo)).toEqual({ lat: "-54.8019", lon: "-68.303" });
  });

  test("refuses files outside the library, and bad values", async () => {
    const [a] = await pictures();
    expect(
      (await ask("/api/edits", { title: "X", edits: [{ files: ["/etc/hosts"] }] })).json.error,
    ).toContain("is in no folder the Site manager reads");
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

/** Six pictures, and a preview of new words and a rating for every one. */
const six = async () => {
  const files = await Promise.all(
    [1, 2, 3, 4, 5, 6].map((n) =>
      photo(
        join(lib, "trip"),
        `IMG_100${n}.jpg`,
        { ...CAMERA, "XMP-dc:Title": "Old" },
        {
          color: `#${String(n).repeat(6)}`,
        },
      ),
    ),
  );
  const preview = await ask("/api/edits", {
    title: "Words and stars",
    edits: files.map((f) => ({ files: [f], set: { title: "New", rating: "4" } })),
  });
  return { files, preview };
};
const title = (f: string) => fileTags(f, "-XMP-dc:Title")["XMP-dc:Title"];
const history = async () =>
  (await ask(`/api/history?album=${encodeURIComponent(WHOLE)}`)).json as {
    id: string;
    title: string;
    files: number;
  }[];
/** Runs exiftool as it is, except as `fail` says for the nth write. */
const failing = (fail: (n: number) => Promise<never> | undefined) => {
  const run = tool.run.bind(tool);
  let writes = 0;
  return vi.spyOn(tool, "run").mockImplementation(async (args: readonly string[]) => {
    // A write, on any system: a Mac writes in place, under another flag.
    if (args.some((arg) => arg.startsWith("-overwrite_original"))) {
      writes += 1;
      const broke = fail(writes);
      if (broke) return broke;
    }
    return run(args);
  });
};
/** Undoes a history entry, as History's Undo does. */
const undoWrite = async (id: string) => {
  const back = await ask(`/api/log/${id}/undo`, {});
  return ask(`/api/previews/${back.json.id}/write`, {});
};

// On each system's way of writing: a Mac writes a file in place, the rest write a new one over it.
describe.each(["linux", "darwin"] as const)(
  "a write stopped partway, as %s writes",
  { tags: ["smoke"], timeout: 60_000 },
  (system) => {
    beforeEach(() => {
      vi.spyOn(process, "platform", "get").mockReturnValue(system);
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    test("by Stop, keeps what it wrote in History with its Undo, and says the rest wait", async () => {
      const { files, preview } = await six();
      const stopAfter = ctx.jobs.listen((news) => {
        if (news.type === "job" && news.job.title === "Words and stars" && news.job.done === 2)
          ctx.jobs.stop(news.job.id);
      });
      const done = await ask(`/api/previews/${preview.json.id}/write`, {});
      stopAfter();
      expect(done.json.error).toMatch(/stopped/);
      expect(files.map(title)).toEqual(["New", "New", "Old", "Old", "Old", "Old"]);
      const [entry] = await history();
      expect(entry).toMatchObject({ title: "Words and stars (stopped partway)", files: 2 });
      expect((await undoWrite(entry?.id as string)).json.written).toBe(2);
      expect(files.map(title)).toEqual(["Old", "Old", "Old", "Old", "Old", "Old"]);
    });

    test("by exiftool failing, keeps the others' writes and names the one that failed", async () => {
      const { files, preview } = await six();
      const spy = failing((n) =>
        n === 3 ? Promise.reject(new Error("exiftool exited")) : undefined,
      );
      const done = await ask(`/api/previews/${preview.json.id}/write`, {});
      spy.mockRestore();
      expect(done.json.written).toBe(5);
      expect(done.json.failed).toEqual([{ file: files[2], error: "exiftool exited" }]);
      const [entry] = await history();
      expect(entry).toMatchObject({ title: "Words and stars", files: 5 });
      expect((await undoWrite(entry?.id as string)).json.written).toBe(5);
    });

    test("by a fault between files, lists what it wrote in History at once", async () => {
      const { files, preview } = await six();
      // Telling the write's progress breaks after the second file.
      const breaks = vi.spyOn(ctx.jobs, "tell").mockImplementation((news) => {
        if (news.type === "job" && news.job.title === "Words and stars" && news.job.done === 2)
          throw new Error("the news broke");
      });
      await ask(`/api/previews/${preview.json.id}/write`, {});
      breaks.mockRestore();
      expect(files.map(title).slice(0, 2)).toEqual(["New", "New"]);
      const [entry] = await history();
      expect(entry).toMatchObject({ title: "Words and stars (stopped partway)" });
      await undoWrite(entry?.id as string);
      expect(files.map(title)).toEqual(["Old", "Old", "Old", "Old", "Old", "Old"]);
    });

    test("by the app closing, lists what it wrote in History at the next start", async () => {
      const { files, preview } = await six();
      // The third write never ends, as when the app is closed while exiftool writes.
      const spy = failing((n) => (n === 3 ? new Promise<never>(() => undefined) : undefined));
      void ask(`/api/previews/${preview.json.id}/write`, {});
      await vi.waitFor(() => expect(spy.mock.calls.length).toBeGreaterThanOrEqual(3));
      spy.mockRestore();
      expect(files.map(title).slice(0, 2)).toEqual(["New", "New"]);
      expect(await history()).toEqual([]);
      // The next start finds the write that never ended.
      app = appOf({ ...ctx, jobs: new Jobs() });
      const [entry] = await history();
      expect(entry).toMatchObject({ title: "Words and stars (stopped partway)" });
      await undoWrite(entry?.id as string);
      expect(files.map(title)).toEqual(["Old", "Old", "Old", "Old", "Old", "Old"]);
      // Found once: the next start lists it no more.
      app = appOf({ ...ctx, jobs: new Jobs() });
      expect(
        (await history()).filter((e) => e.title === "Words and stars (stopped partway)"),
      ).toHaveLength(1);
    });
  },
);

describe("undoing", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("an undo's edits leave out the fields changed since", () => {
    const undo = [
      { files: ["a.jpg"], set: { title: "Old" }, clear: ["alt" as const] },
      { files: ["b.jpg"], set: { title: "B" } },
    ];
    const wrote = [
      { file: "a.jpg", field: "title", to: "New" },
      { file: "a.jpg", field: "alt", to: "A" },
      { file: "b.jpg", field: "title", to: "Bee" },
    ];
    const now = [
      { file: "a.jpg", field: "title", from: "New", to: "Old" },
      { file: "a.jpg", field: "alt", from: "Later", to: "" },
      { file: "b.jpg", field: "title", from: "Changed", to: "B" },
      { file: "c.jpg", field: "title", from: "x", to: "y" },
    ];
    expect(undoNow(undo, now, wrote)).toEqual({
      edits: [{ files: ["a.jpg"], set: { title: "Old" } }],
      held: [
        { file: "a.jpg", field: "alt" },
        { file: "b.jpg", field: "title" },
      ],
    });
    expect(undoNow([{ files: ["a.jpg"], clear: ["alt"] }], [], wrote).edits).toEqual([
      { files: ["a.jpg"], clear: ["alt"] },
    ]);
    // A time changed since holds its zone too, and a place's names stay with its point.
    const linked = undoNow(
      [{ files: ["a.jpg"], set: { taken: "2024:12:28 09:00:00", zone: "-03:00", lat: "1" } }],
      [{ file: "a.jpg", field: "taken", from: "2024:12:28 11:00:00", to: "2024:12:28 09:00:00" }],
      [
        { file: "a.jpg", field: "taken", to: "2024:12:28 10:00:00" },
        { file: "a.jpg", field: "zone", to: "-02:00" },
      ],
    );
    expect(linked).toEqual({
      edits: [{ files: ["a.jpg"], set: { lat: "1" } }],
      held: [
        { file: "a.jpg", field: "taken" },
        { file: "a.jpg", field: "zone" },
      ],
    });
  });
});

/** A picture whose face regions name some people. */
const faced = (name: string, faces: string[], who: string[] = [], color = "#303030") =>
  photo(
    join(lib, "trip"),
    name,
    {
      ...CAMERA,
      "XMP-lr:HierarchicalSubject": who,
      "XMP-mwg-rs:RegionInfo": `{RegionList=[${faces.map((f) => `{Name=${f},Type=Face}`).join(",")}]}`,
    },
    { color },
  );

/** A file's Who tags as written. */
const whoIn = (f: string) =>
  fileTags(f, "-XMP-lr:HierarchicalSubject")["XMP-lr:HierarchicalSubject"];

describe("faces", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("lists each face, tags the pictures chosen, and leaves the rest", async () => {
    const a = await faced("a.jpg", ["Ana", "Cy"], [], "#310000");
    const b = await faced("b.jpg", ["Ana"], [], "#320000");
    await faced("c.jpg", ["Ana"], ["Who|Family|Ana"], "#330000");
    const faces = (await ask("/api/faces")).json;
    expect(faces).toEqual([
      { name: "Ana", untagged: [a, b], tagged: 1, paths: ["Family|Ana"] },
      { name: "Cy", untagged: [a], tagged: 0, paths: [] },
    ]);
    const preview = await ask("/api/faces/tag", { name: "ana", tag: "who|Family|Ana" });
    expect(preview.json).toMatchObject({
      title: "Who › Family › Ana for 2 pictures of ana",
      choose: true,
      pictures: true,
    });
    expect(preview.json.changes.map((c: { key: string }) => c.key)).toEqual([
      `${a}\u0000who`,
      `${b}\u0000who`,
    ]);
    // Only the pictures left checked are written, and only their files must be as they were
    // read: the one left unchecked changed since, and the write still goes.
    utimesSync(a, new Date(0), new Date(0));
    const done = await ask(`/api/previews/${preview.json.id}/write`, { accept: [`${b}\u0000who`] });
    expect(done.json.written).toBe(1);
    expect(whoIn(a)).toBeUndefined();
    expect(whoIn(b)).toBe("Who|Family|Ana");
    expect((await ask("/api/faces")).json[0]).toMatchObject({
      name: "Ana",
      untagged: [a],
      tagged: 2,
    });
    // A picked picture that changed since is still refused.
    const late = await ask("/api/faces/tag", { name: "Ana", tag: "who|Family|Ana", files: [a] });
    utimesSync(a, new Date(1000), new Date(1000));
    const refused = await ask(`/api/previews/${late.json.id}/write`, { accept: [`${a}\u0000who`] });
    expect(refused.json.error).toContain("changed since the preview");
    // Unchecking every picture writes nothing.
    const again = await ask("/api/faces/tag", { name: "Ana", tag: "who|Family|Ana", files: [a] });
    expect((await ask(`/api/previews/${again.json.id}/write`, { accept: [] })).json.error).toBe(
      "accept a change to write",
    );
    // Written whole when nothing is chosen.
    expect((await ask(`/api/previews/${again.json.id}/write`, {})).json.written).toBe(1);
    expect((await ask("/api/faces/tag", { name: "Ana", tag: "who|Ana" })).json.error).toBe(
      "no picture of Ana is left to tag",
    );
  });
});

/** A picture in the trip folder with plain keywords, and Who, What or Scene tags if given. */
const plain = (name: string, keywords: string[], tree: string[] = []) =>
  photo(join(lib, "trip"), name, {
    ...CAMERA,
    "ExifIFD:DateTimeOriginal": "2024:12:24 10:00:00",
    "XMP-dc:Subject": keywords,
    ...(tree.length ? { "XMP-lr:HierarchicalSubject": tree } : {}),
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
    // With Dev on it is refused before a file is written: the records couldn't follow.
    const off = followDev(() => true);
    const refused = await ask(`/api/previews/${preview.json.id}/write`, {});
    off();
    expect(refused.json.error).toContain(
      "Dev is on, and writing studio/albums/antarctica's record",
    );
    expect(fileTags(a, "-XMP-lr:HierarchicalSubject")["XMP-lr:HierarchicalSubject"]).toContain(
      "What|Animals|Seals|Harbor",
    );
    const renamed = await ask(`/api/previews/${preview.json.id}/write`, {});
    expect(renamed.json.written).toBe(2);
    expect(renamed.json.records).toBe(true);
    expect(fileTags(a, "-XMP-lr:HierarchicalSubject")["XMP-lr:HierarchicalSubject"]).toContain(
      "What|Animals|Seal|Harbor",
    );
    // The records changed too, which an undo here can't put back.
    expect((await ask(`/api/history?album=${encodeURIComponent(WHOLE)}`)).json[0]).toMatchObject({
      records: true,
    });
    expect((await ask(`/api/log/${renamed.json.log}/undo`, {})).json.error).toBe(
      "Rename what|Animals|Seals into what|Animals|Seal changed the media records too, so it can't be undone here: change the tags back",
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
    // Records changed after the preview: nothing is written.
    putRecord(site, "studio/albums/antarctica", {
      kind: "album",
      next: 4,
      files: [
        imageEntry(1, { tags: { what: ["Animals|Seal"] } }),
        imageEntry(2, { tags: { what: ["Ice"] } }),
        imageEntry(3, { tags: { what: ["Ice"] } }),
      ],
      runs: [],
    });
    expect((await ask(`/api/previews/${merge.json.id}/write`, {})).json.error).toBe(
      "the media records changed since the preview: preview it again",
    );
  });

  test("files a plain keyword under a group once for every picture that has it", async () => {
    const a = await plain("IMG_0101.jpg", ["Penguin", "Snow"]);
    const b = await plain("IMG_0102.jpg", ["penguin"], ["What|Penguin"]);
    await plain("IMG_0103.jpg", ["Snow"]);
    expect((await ask("/api/tags")).json.keywords).toEqual([
      { tag: "Snow", pictures: 2 },
      { tag: "Penguin", pictures: 1 },
    ]);
    const preview = await ask("/api/tags/change", {
      verb: "file",
      tags: ["Penguin"],
      into: "what",
    });
    expect(preview.json.title).toBe("File Penguin under what");
    expect(preview.json).not.toHaveProperty("records");
    // Only the picture with the keyword changes; one already tagged What|Penguin has none left.
    expect(new Set(preview.json.changes.map((c: { file: string }) => c.file))).toEqual(
      new Set([a]),
    );
    expect((await ask(`/api/previews/${preview.json.id}/write`, {})).json.written).toBe(1);
    expect(fileTags(a, "-XMP-lr:HierarchicalSubject")["XMP-lr:HierarchicalSubject"]).toEqual(
      "What|Penguin",
    );
    const tags = (await ask("/api/tags")).json;
    expect(tags.keywords).toEqual([{ tag: "Snow", pictures: 2 }]);
    // The picture tagged already keeps its one tag.
    expect(tags.what).toEqual([{ tag: "Penguin", pictures: 2 }]);
    expect(fileTags(b, "-XMP-lr:HierarchicalSubject")["XMP-lr:HierarchicalSubject"]).toEqual(
      "What|Penguin",
    );
    // People are Who tags: a name files there like any keyword.
    const who = await ask("/api/tags/change", { verb: "file", tags: ["Snow"], into: "Who" });
    expect(who.json.title).toBe("File Snow under who");
    expect(
      (await ask("/api/tags/change", { verb: "file", tags: ["Snow"], into: "gear" })).json.error,
    ).toBe("file keywords under who, what or scene");
    expect(
      tagEdits(
        [
          {
            files: ["1.jpg"],
            facts: { ...noFacts(), what: ["Ice"], keywords: ["Ice", "Sun"] },
            faces: [],
          },
        ],
        { verb: "file", tags: ["ice"], into: "what" },
      ),
    ).toEqual([{ files: ["1.jpg"], set: { what: "Ice", keywords: "Sun" } }]);
    expect(() => tagEdits([], { verb: "file", tags: [], into: "what" })).toThrow(
      "name the keywords to file",
    );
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
          { files: ["1.jpg"], facts, faces: [] },
          { files: ["2.jpg"], facts: { ...noFacts(), what: ["a"] }, faces: [] },
        ],
        { verb: "retire", tags: ["a"] },
      ),
    ).toEqual([
      { files: ["1.jpg"], set: { what: "Keep" } },
      { files: ["2.jpg"], clear: ["what"] },
    ]);
    expect(
      tagsOf([{ files: ["k.jpg"], facts: { ...noFacts(), keywords: ["Snow", "snow"] }, faces: [] }])
        .keywords,
    ).toEqual([{ tag: "Snow", pictures: 1 }]);
  });
});
