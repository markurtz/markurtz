// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The cloud edit routes: preview, run by the preview's id, the album's history and undo, the
// changes waiting to be written back.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { imageFile } from "@markurtz/media-contract/files";
import { CachedExifTool, Caches } from "../../../../src/app/cache.ts";
import { EMPTY, saveLocal } from "../../../../src/app/albums/local.ts";
import type { Change } from "../../../../src/app/albums/types.ts";
import { logTo, logWrite } from "../../../../src/app/history/log.ts";
import type { CloudPlan } from "../../../../src/app/cloud-edit/edit.ts";
import {
  addWaiting,
  readWaiting,
  waitingFile,
  waitingOf,
} from "../../../../src/app/cloud-edit/waiting.ts";
import { KEEP_PREVIEWS } from "../../../../src/app/previews.ts";
import { Jobs } from "../../../../src/app/jobs.ts";
import { InputError } from "../../../../src/shared/job.ts";
import { appOf, type AppContext, KEY_COOKIE } from "../../../../src/app/server.ts";
import { albumClaim, keeperOf } from "../../../../src/app/sync/keep.ts";
import { galleryReader } from "../../../../src/app/status.ts";
import { readRecord } from "../../../../src/catalog/records.ts";
import { Gazetteer } from "../../../../src/meta/places.ts";
import { probe } from "../../../../src/sync/make/video.ts";
import { scratch } from "../../../helpers/media.ts";
import { imageEntry, putRecord, siteCopy } from "../../../helpers/site.ts";

const KEY = "launch-key";
const PORT = 5197;
const ANT = "studio/albums/antarctica";
const caches = new Caches();
const tool = new CachedExifTool(caches);

let site = "";
let local = "";
/** Where the tool stages web copies for Publish. */
let staged = "";
let ctx: AppContext;
let app: ReturnType<typeof appOf>;
/** How often a run dropped the cache of client galleries. */
let forgot = 0;

beforeEach(async () => {
  site = siteCopy();
  vi.stubEnv("MANAGE_SITE", site);
  vi.stubEnv("MANAGE_DRIVER", "");
  vi.stubEnv("MANAGE_CLIENT_DIR", scratch());
  staged = scratch();
  vi.stubEnv("MANAGE_STAGED", staged);
  vi.stubEnv("CI", "");
  const d = scratch();
  const trip = join(d, "trip");
  mkdirSync(trip);
  local = join(d, "settings.yaml");
  saveLocal({ ...EMPTY, albums: { [ANT]: [{ path: trip }] } }, local);
  ctx = {
    key: KEY,
    port: PORT,
    mode: { dev: false },
    localFile: local,
    jobs: new Jobs(),
    scanner: { tool, places: new Gazetteer(tool), probe, gallery: galleryReader(false) },
    forgetGalleries: () => {
      forgot += 1;
    },
  };
  forgot = 0;
  app = appOf(ctx);
  putRecord(site, ANT, {
    kind: "album",
    next: 3,
    files: [
      imageEntry(1, { widths: [480] }),
      imageEntry(2, { name: "IMG_0002.jpg", widths: [480] }),
    ],
  });
  for (const n of ["01", "02"]) {
    const copy = join(site, "public/media", imageFile(`${ANT}/${n}`, "0123abcd", 480));
    mkdirSync(dirname(copy), { recursive: true });
    // oxlint-disable-next-line no-await-in-loop -- two small pictures
    await sharp({ create: { width: 8, height: 8, channels: 3, background: "#fff" } })
      .webp()
      .toFile(copy);
  }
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
  const res = await app.request(`/api${path}`, {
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

/** A change to cloud pictures of the album. */
const edit = (entries: readonly string[], set: Change["set"]): Change => ({
  id: "c1",
  title: "Words",
  set,
  add: [],
  remove: [],
  targets: entries.map((entry) => ({ ref: { files: [], cloud: { album: ANT, entry } }, was: {} })),
  source: "edit",
});

/** The next job run fails, as one stopped part-way does. */
const stopped = () => vi.spyOn(ctx.jobs, "run").mockRejectedValueOnce(new Error("stopped"));

const history = (): Promise<{ json: any }> => ask(`/history?album=${encodeURIComponent(ANT)}`);

describe("cloud edit routes", { tags: ["smoke"], timeout: 30_000 }, () => {
  test("previews, runs once, keeps history and the write back, and undoes", async () => {
    const preview = await ask("/cloud-edit/preview", {
      album: ANT,
      changes: [edit(["1"], { alt: "A seal" })],
    });
    expect(preview.json).toMatchObject({
      album: ANT,
      dev: false,
      title: "On the site: alt for IMG_0001.jpg",
      pictures: [
        { entry: "1", changes: [{ field: "alt", from: "A penguin on a rock", to: "A seal" }] },
      ],
    });
    const ran = await ask(`/cloud-edit/${preview.json.id}/run`, {});
    expect(ran.json).toMatchObject({ written: 1, stamped: 1, failed: [] });
    // The stamped copy waits in the staging folder for Publish: the host is left as it was.
    const copies = (dir: string) =>
      readdirSync(join(dir, ANT), { recursive: true }).filter((f) => String(f).endsWith(".webp"));
    expect(copies(staged)).toHaveLength(1);
    expect(copies(join(site, "public/media"))).toHaveLength(2);
    // A client gallery could be what changed: the cached galleries are read again.
    expect(forgot).toBe(1);
    expect(readRecord(ANT)?.files[0]?.alt).toBe("A seal");
    expect((await ask(`/cloud-edit/${preview.json.id}/run`, {})).json.error).toBe(
      "that preview is gone: preview it again",
    );
    const listed = await history();
    expect(listed.json).toEqual([
      expect.objectContaining({ id: ran.json.log, kind: "cloud", undoable: true, files: 1 }),
    ]);
    const waiting = await ask(`/cloud-edit/waiting?album=${encodeURIComponent(ANT)}`);
    expect(waiting.json).toEqual([
      expect.objectContaining({
        id: `cloud-${ran.json.log}-1`,
        title: "alt for IMG_0001.jpg",
        set: { alt: "A seal" },
        reason: "made in the cloud",
      }),
    ]);

    const undo = await ask(`/cloud-edit/undo/${ran.json.log}`, {});
    expect(undo.json.pictures[0].changes).toEqual([
      { field: "alt", from: "A seal", to: "A penguin on a rock" },
    ]);
    const undone = await ask(`/cloud-edit/${undo.json.id}/run`, {});
    expect(readRecord(ANT)?.files[0]?.alt).toBe("A penguin on a rock");
    const after = (await history()).json;
    expect(after[1]).toMatchObject({ undoneBy: undone.json.log, undoable: false });
    expect(after[0]).toMatchObject({ undoes: ran.json.log });
    // The undo's value replaces the edit's in the write back.
    expect(readWaiting(local, ANT).map((c) => c.set)).toEqual([{ alt: "A penguin on a rock" }]);
    expect((await ask(`/cloud-edit/undo/${ran.json.log}`, {})).status).toBe(400);
    const dropped = await ask("/cloud-edit/waiting/drop", {
      album: ANT,
      ids: [`cloud-${undone.json.log}-1`, "nope"],
    });
    expect(dropped.json).toEqual({ dropped: 1 });
    expect((await ask("/cloud-edit/waiting/drop", { album: ANT, ids: ["nope"] })).json).toEqual({
      dropped: 0,
    });
  });

  test("undoes a fact added to an empty one, writes back a cleared one, and marks a fact changed since", async () => {
    const run = async (changes: Change[]): Promise<any> => {
      const look = await ask("/cloud-edit/preview", { album: ANT, changes });
      return (await ask(`/cloud-edit/${look.json.id}/run`, {})).json;
    };
    // A caption added where there was none comes off again on undo.
    const added = await run([edit(["2"], { caption: "Ice" })]);
    const undo = await ask(`/cloud-edit/undo/${added.log}`, {});
    expect(undo.json.pictures[0].changes).toEqual([{ field: "caption", from: "Ice", to: "" }]);
    await ask(`/cloud-edit/${undo.json.id}/run`, {});
    expect(readRecord(ANT)?.files[1]?.caption).toBeUndefined();
    // A fact cleared in the cloud is cleared in the files too.
    await run([edit(["1"], { caption: "Rock" })]);
    const gone = await run([edit(["1"], { caption: "" })]);
    expect(readWaiting(local, ANT).find((c) => c.id === `cloud-${gone.log}-1`)?.set).toEqual({
      caption: "",
    });
    // An undo marks a fact that changed after the edit it undoes.
    const first = await run([edit(["2"], { title: "Floe" })]);
    await run([edit(["2"], { title: "Berg" })]);
    const marked = await ask(`/cloud-edit/undo/${first.log}`, {});
    expect(marked.json.pictures[0].changes).toEqual([
      { field: "title", from: "Berg", to: "", since: true },
    ]);
  });

  test("keeps a preview refused at run time, and refuses an undo it can't make", async () => {
    const preview = await ask("/cloud-edit/preview", {
      album: ANT,
      changes: [edit(["2"], { title: "Ice" })],
    });
    putRecord(site, ANT, {
      kind: "album",
      next: 3,
      files: [imageEntry(1, { widths: [480] }), imageEntry(2, { title: "Other", widths: [480] })],
    });
    const refused = await ask(`/cloud-edit/${preview.json.id}/run`, {});
    expect(refused.json.error).toBe(`${ANT}'s record changed since the preview: preview it again`);
    // Refused before anything was written, so it is still there to run once fixed.
    expect((await ask(`/cloud-edit/${preview.json.id}/run`, {})).status).toBe(400);
    const files = logWrite(local, {
      title: "Words",
      files: 1,
      undo: [{ files: [join(dirname(local), "trip", "a.jpg")] }],
      wrote: [],
    });
    expect((await ask(`/cloud-edit/undo/${files?.id}`, {})).json.error).toBe(
      "Words wrote files: undo it there",
    );
    // A site edit logged with nothing to put back, as an older run kept them.
    const kept = logTo(local, [ANT], {
      title: `Cover of ${ANT}`,
      files: 0,
      kind: "cloud",
      undo: [],
      wrote: [],
    });
    const arranged = (await history()).json.find((h: { id: string }) => h.id === kept?.id);
    expect(arranged).toMatchObject({ kind: "cloud", undoable: false });
    expect((await ask(`/cloud-edit/undo/${arranged.id}`, {})).json.error).toBe(
      `Cover of ${ANT} can't be undone: it kept nothing to put back`,
    );
    expect((await ask("/cloud-edit/preview", { album: ANT, changes: [] })).status).toBe(400);
    // Only the latest previews are kept.
    const look = { album: ANT, changes: [edit(["1"], { title: "Seal" })] };
    const first = await ask("/cloud-edit/preview", look);
    for (let i = 0; i < KEEP_PREVIEWS; i++)
      // oxlint-disable-next-line no-await-in-loop -- one preview after another
      await ask("/cloud-edit/preview", look);
    expect((await ask(`/cloud-edit/${first.json.id}/run`, {})).json.error).toBe(
      "that preview is gone: preview it again",
    );
  });

  test("waits while the album's Sync runs: one writer at a time, and the preview is kept", async () => {
    const preview = await ask("/cloud-edit/preview", {
      album: ANT,
      changes: [edit(["2"], { title: "Ice" })],
    });
    const run = () => ask(`/cloud-edit/${preview.json.id}/run`, {});
    const during = await keeperOf(ctx).holding(albumClaim(`/${ANT}/`), "Sync", run);
    expect(during.status).toBe(400);
    expect(during.json.error).toContain("waits: another one is running for this album");
    // Another album's writer doesn't hold it.
    const after = await keeperOf(ctx).holding(albumClaim("studio/albums/other"), "Sync", run);
    expect(after.json.written).toBe(1);
  });

  test("a run that fails or is stopped part-way still reads client galleries afresh", async () => {
    const preview = await ask("/cloud-edit/preview", {
      album: ANT,
      changes: [edit(["1"], { alt: "A seal" })],
    });
    stopped();
    expect((await ask(`/cloud-edit/${preview.json.id}/run`, {})).status).toBe(500);
    expect(forgot).toBe(1);
  });

  test("with Dev on, leaves a public album alone: it has no dev host", async () => {
    ctx.mode.dev = true;
    try {
      const asks = [
        ask("/cloud-edit/preview", { album: ANT, changes: [edit(["2"], { title: "Ice" })] }),
      ];
      for (const refused of await Promise.all(asks)) {
        expect(refused.status).toBe(400);
        expect(refused.json.error).toContain("Dev is on, and ");
        expect(refused.json.error).toContain("has no dev host");
      }
    } finally {
      ctx.mode.dev = false;
    }
  });
});

describe("changes waiting to be written back", { tags: ["sanity"] }, () => {
  test("keeps the latest value of each fact, and says when its file is broken", () => {
    const one = { ...edit(["1"], { alt: "A", title: "T" }), id: "w1" };
    addWaiting(local, ANT, [one]);
    addWaiting(local, ANT, [{ ...edit(["1"], { alt: "B" }), id: "w2" }]);
    addWaiting(local, ANT, [{ ...edit(["1"], { title: "U" }), id: "w3" }]);
    expect(readWaiting(local, ANT).map((c) => [c.id, c.set])).toEqual([
      ["w2", { alt: "B" }],
      ["w3", { title: "U" }],
    ]);
    const plan = {
      album: ANT,
      pictures: [
        { entry: "a", name: "A.jpg", changes: [], was: { who: [] }, now: { who: ["Lee"] } },
      ],
    } as unknown as CloudPlan;
    expect(waitingOf(plan, "L1")[0]?.targets[0]?.ref).toEqual({
      files: [],
      cloud: { album: ANT, entry: "a" },
    });
    writeFileSync(waitingFile(local, ANT), '{"not": "a list"}');
    expect(() => readWaiting(local, ANT)).toThrow("can't be read, so the site edits waiting");
    writeFileSync(waitingFile(local, ANT), "[cut sho");
    expect(() => readWaiting(local, ANT)).toThrow(InputError);
    // A new edit sets the broken file aside, kept for a look, and starts afresh.
    addWaiting(local, ANT, [one]);
    expect(readWaiting(local, ANT).map((c) => c.id)).toEqual(["w1"]);
    expect(readFileSync(`${waitingFile(local, ANT)}.broken`, "utf8")).toBe("[cut sho");
  });
});
