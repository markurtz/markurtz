// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The album routes through the app: the albums, one album, its media as a job, a cloud
// thumbnail, and the local settings. On a scratch copy of the site.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { parse } from "yaml";
import { EMPTY, saveLocal } from "../../../../src/app/albums/local.ts";
import { filmUrlOf } from "../../../../src/app/albums/routes.ts";
import { CachedExifTool, Caches } from "../../../../src/app/cache.ts";
import { Jobs, type News } from "../../../../src/app/jobs.ts";
import { tickedDir } from "../../../../src/sync/ticked.ts";
import { appOf, type AppContext, KEY_COOKIE } from "../../../../src/app/server.ts";
import { galleryReader } from "../../../../src/app/status.ts";
import { Gazetteer } from "../../../../src/meta/places.ts";
import type { Storage } from "../../../../src/storage.ts";
import { probe } from "../../../../src/sync/make/video.ts";
import { photo, scratch } from "../../../helpers/media.ts";
import { content, imageEntry, putRecord, siteCopy } from "../../../helpers/site.ts";

const KEY = "launch-key";
const PORT = 5199;
const caches = new Caches();
const tool = new CachedExifTool(caches);
const ANT = "studio/albums/antarctica";

let site = "";
let pics = "";
let local = "";
let ctx: AppContext;
let news: News[];

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MEDIA_SITE", site);
  vi.stubEnv("MEDIA_DRIVER", "");
  vi.stubEnv("MEDIA_CLIENT_DIR", scratch());
  vi.stubEnv("CI", "");
  const d = scratch();
  pics = join(d, "Antarctica");
  mkdirSync(pics);
  local = join(d, "settings.yaml");
  saveLocal({ ...EMPTY, albums: { [ANT]: [{ path: pics }] } }, local);
  news = [];
  const jobs = new Jobs();
  jobs.listen((n) => news.push(n));
  const media = {
    name: "media",
    bytes: (key: string) =>
      Promise.resolve(key.endsWith(".webp") ? new TextEncoder().encode("webp") : undefined),
  } as unknown as Storage;
  ctx = {
    key: KEY,
    port: PORT,
    mode: { dev: false },
    localFile: local,
    jobs,
    scanner: { tool, places: new Gazetteer(tool), probe, gallery: galleryReader(false) },
    thumbs: { media: () => media, dir: scratch() },
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await tool.close();
  caches.close();
});

/** The app, as one launch: made on the first call after the context changes. */
let app: ReturnType<typeof appOf> | undefined;
let made: AppContext | undefined;

/** Asks the app as the page does. */
const ask = (path: string, init: RequestInit = {}) => {
  if (made !== ctx) {
    app = appOf(ctx);
    made = ctx;
  }
  return (app as ReturnType<typeof appOf>).request(`/api${path}`, {
    ...init,
    headers: {
      host: `127.0.0.1:${PORT}`,
      cookie: `${KEY_COOKIE}=${KEY}`,
      "content-type": "application/json",
      ...init.headers,
    },
  });
};

/** The JSON a call answers. */
const json = async <T = Record<string, unknown>>(path: string, init?: RequestInit): Promise<T> =>
  (await (await ask(path, init)).json()) as T;

/** A POST of a JSON body. */
const post = (path: string, body: unknown) =>
  ask(path, { method: "POST", body: JSON.stringify(body) });

describe("the album routes", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("what needs attention is counted in the background for albums not opened, and kept over a restart", async () => {
    putRecord(site, ANT, { kind: "album", next: 2, files: [imageEntry(1)] });
    await photo(pics, "a.jpg", { "ExifIFD:DateTimeOriginal": "2024:12:28 09:00:00" });
    type Rows = { albums: { id: string; attention?: number }[] };
    const row = async () => (await json<Rows>("/albums")).albums.find((r) => r.id === ANT);
    // Not counted unless the app is told to: tests of other things read no album behind them.
    expect(await row()).not.toHaveProperty("attention");
    app = undefined;
    ctx = { ...ctx, countUnopened: true };
    const told = new Promise<void>((done) => {
      ctx.jobs.listen((heard) => (heard.type === "library" ? done() : undefined));
    });
    expect(await row()).not.toHaveProperty("attention");
    await told;
    // Counted without the album being opened, and with no job in the tray.
    expect(await row()).toMatchObject({ attention: 0 });
    expect(ctx.jobs.list()).toEqual([]);
    // A restart reads the counts back.
    app = undefined;
    ctx = { ...ctx, countUnopened: false };
    expect(await row()).toMatchObject({ attention: 0 });
  });

  test("list the albums, and read one's media as a job", async () => {
    putRecord(site, ANT, { kind: "album", next: 2, files: [imageEntry(1)] });
    await photo(pics, "a.jpg", { "ExifIFD:DateTimeOriginal": "2024:12:28 09:00:00" });
    type Rows = { albums: { id: string; empty?: true; attention?: number }[] };
    const listed = (await json<Rows>("/albums")).albums;
    expect(listed.find((r) => r.id === ANT)).toMatchObject({ count: 1, folders: 1 });
    // Every other item the site has a file for lists too, with nothing sent yet.
    expect(listed.find((r) => r.id === "studio/albums/iceland-2025")).toMatchObject({
      empty: true,
      count: 0,
    });
    const media = await json<{ pictures: { where: string }[] }>(`/albums/media?id=${ANT}`);
    expect(media.pictures.map((p) => p.where)).toEqual(["local", "cloud"]);
    expect(media).not.toHaveProperty("attention");
    expect(ctx.jobs.list()[0]).toMatchObject({
      title: "Loading Silence at the Bottom of the World",
      state: "done",
    });
    // What needed Mark when it was read shows in the list after.
    expect((await json<Rows>("/albums")).albums.find((r) => r.id === ANT)).toMatchObject({
      attention: 0,
    });
    // Dev's galleries are other ones: what was read without it isn't Dev's.
    ctx.mode.dev = true;
    expect((await json<Rows>("/albums")).albums.find((r) => r.id === ANT)).not.toHaveProperty(
      "attention",
    );
    ctx.mode.dev = false;
    // Three parts of the page asking at once: one read, one job in the tray, the same answer.
    const before = ctx.jobs.list().length;
    const three = await Promise.all(
      [1, 2, 3].map(() => json<{ pictures: unknown[] }>(`/albums/media?id=${ANT}`)),
    );
    expect(ctx.jobs.list()).toHaveLength(before + 1);
    expect(three[1]).toEqual(three[0]);
    expect(three[2]).toEqual(three[0]);
    // A folder changing between asks reads again: what was read before is out of date.
    const read = json(`/albums/media?id=${ANT}`);
    ctx.jobs.tell({ type: "changed", folder: pics });
    await Promise.all([read, json(`/albums/media?id=${ANT}`)]);
    expect(ctx.jobs.list()[0]).toMatchObject({ state: "done" });
    // The folders inside an attached folder, and none of any other folder.
    expect(await json(`/albums/tree?path=${encodeURIComponent(pics)}`)).toMatchObject({
      path: pics,
      files: 1,
    });
    expect((await ask("/albums/tree?path=/etc")).status).toBe(400);
    // The pictures ticked to go: a page sent before ticking starts with what is on the site.
    type Ticked = { stamp: string; ticked: { name: string }[]; from: string };
    const first = await json<Ticked>(`/albums/ticked?album=${ANT}`);
    expect(first).toMatchObject({ from: "moved", ticked: [{ name: "IMG_0001.jpg" }] });
    const tick = (stamp: string, on: object[], off: object[] = []) =>
      ask("/albums/ticked", {
        method: "POST",
        body: JSON.stringify({ album: ANT, stamp, on, off }),
      });
    const wrote = await tick(first.stamp, [{ name: "a.jpg", file: join(pics, "a.jpg") }]);
    const { stamp } = (await wrote.json()) as { stamp: string };
    expect(stamp).not.toBe(first.stamp);
    expect((await json<Ticked>(`/albums/ticked?album=/${ANT}/`)).ticked.map((t) => t.name)).toEqual(
      ["IMG_0001.jpg", "a.jpg"],
    );
    // Ticks made over an older read are refused, with the list as it is now.
    const stale = await tick(first.stamp, [], [{ name: "a.jpg" }]);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: "changed since you looked", stamp });
    // A client gallery sent before ticking starts with the photos it has.
    ctx = {
      ...ctx,
      scanner: {
        ...ctx.scanner,
        gallery: (id) =>
          Promise.resolve(
            id === "lee-party"
              ? ({
                  id,
                  photos: [
                    { id: "p1", fp: "f".repeat(64), file: "p1.jpg" },
                    { id: "p2", file: "p2.jpg" },
                  ],
                } as never)
              : undefined,
          ),
      },
    };
    expect(await json("/albums/ticked?album=studio/clients/lee-party")).toMatchObject({
      from: "moved",
      ticked: [{ fingerprint: "f".repeat(64), name: "p1.jpg" }, { name: "p2.jpg" }],
    });
    // A client gallery with no photos sent and no list has nothing ticked.
    expect(await json("/albums/ticked?album=studio/clients/nobody")).toMatchObject({
      from: "new",
      ticked: [],
    });
    expect((await ask("/albums/ticked?album=/etc")).status).toBe(400);
    // No list is kept for a page the site doesn't have.
    const nowhere = await ask("/albums/ticked", {
      method: "POST",
      body: JSON.stringify({ album: "studio/albums/nope", stamp: "", on: [{ name: "a.jpg" }] }),
    });
    expect(nowhere.status).toBe(400);
    expect(existsSync(join(tickedDir(), `${encodeURIComponent("studio/albums/nope")}.json`))).toBe(
      false,
    );
    // A folder is no album: only items are read.
    expect((await ask("/albums/media?id=/etc")).status).toBe(400);
    expect((await ask("/albums/media")).status).toBe(400);
  });

  test("an album's gear says what its pictures on the site were taken with, beside typed facts", async () => {
    // Antarctica's facts say "Canon EOS R8", typed; its pictures on the site also have a phone's.
    putRecord(site, ANT, {
      kind: "album",
      next: 3,
      files: [
        { ...imageEntry(1), camera: "EOS R8" },
        { ...imageEntry(2), camera: "Apple iPhone 15 Pro" },
      ],
    });
    expect(await json(`/albums/gear?id=${ANT}`)).toEqual({
      camera: "EOS R8 and Apple iPhone 15 Pro",
    });
    // A page with no record, or a client gallery, has no gear to guess from.
    expect(await json("/albums/gear?id=studio/albums/nowhere")).toEqual({});
    expect(await json("/albums/gear?id=studio/clients/lee-party")).toEqual({});
  });

  test("an album suggests the gear Toolkit lacks and gives the tag lists; Add is one press", async () => {
    putRecord(site, ANT, {
      kind: "album",
      next: 3,
      files: [
        { ...imageEntry(1), camera: "EOS R8", lens: "RF800mm F11" },
        { ...imageEntry(2), camera: "Apple iPhone 15 Pro" },
      ],
    });
    const toolkit = content(site, "toolkit/page.yaml");
    type Said = {
      gear: { kind: string; name: string; to?: string }[];
      lists: Record<string, string[]>;
    };
    const said = await json<Said>(`/albums/suggest?id=${ANT}`);
    expect(said.lists).toEqual({ who: [], what: [], scene: [] });
    // A lens Toolkit has a group for says where it would go; a phone, with no group, says none.
    expect(said.gear).toEqual([
      { kind: "camera", name: "Apple iPhone 15 Pro" },
      { kind: "lens", name: "RF800mm F11", to: "Lenses › Telephoto" },
    ]);
    // Asking changes nothing outside the album.
    expect(content(site, "toolkit/page.yaml")).toBe(toolkit);
    expect(
      await (await post("/albums/suggest/tag", { tag: "what|Animals|Penguins" })).json(),
    ).toEqual({
      added: true,
    });
    expect(parse(content(site, "site.yaml"))).toMatchObject({
      labels: { media: { what: ["Animals|Penguins"] } },
    });
    expect((await post("/albums/suggest/tag", { tag: "penguins" })).status).toBe(400);
    // Words the site's lists can't hold are refused, and the file stays as it was.
    const lists = content(site, "site.yaml");
    const refused = await Promise.all([
      ...[
        "what|  ",
        "scene|a||b|",
        "who|Ana\nBo",
        " what|x",
        "what| Seals",
        "who|[Clients]|Ana",
      ].map((tag) => post("/albums/suggest/tag", { tag })),
      ...["", " RF50mm", "RF50mm\nF1.8"].map((name) =>
        post("/albums/suggest/gear", { kind: "lens", name }),
      ),
    ]);
    expect(refused.map((r) => r.status)).toEqual(Array.from({ length: 9 }, () => 400));
    expect(content(site, "site.yaml")).toBe(lists);
    const added = await post("/albums/suggest/gear", { kind: "lens", name: "RF800mm F11" });
    expect(await added.json()).toEqual({ name: "RF800mm F11", to: "Lenses › Telephoto" });
    expect(content(site, "toolkit/page.yaml")).toContain("RF800mm F11");
    const phone = await post("/albums/suggest/gear", {
      kind: "camera",
      name: "Apple iPhone 15 Pro",
    });
    expect(phone.status).toBe(400);
    // A client gallery has no gear to suggest.
    expect((await json<Said>("/albums/suggest?id=studio/clients/lee-party")).gear).toEqual([]);
  });

  test("one broken record leaves the list standing, and its album says it can't be checked", async () => {
    putRecord(site, ANT, { kind: "album", next: 2, files: [imageEntry(1)] });
    const broken = "studio/albums/iceland-2025";
    putRecord(site, broken, { kind: "album", files: [{ n: 1 }] } as never);
    await photo(pics, "a.jpg", { "ExifIFD:DateTimeOriginal": "2024:12:28 09:00:00" });
    type List = { albums: { id: string }[]; problems: string[] };
    const { albums, problems } = await json<List>("/albums");
    expect(albums.map((a) => a.id)).toContain(ANT);
    expect(
      problems.some(
        (p) => p.startsWith(`${broken}: `) && p.includes("can't read its record file ("),
      ),
    ).toBe(true);
    // Another album still reads, and is checked.
    const ant = await json<{ unchecked?: unknown }>(`/albums/media?id=${ANT}`);
    expect(ant).not.toHaveProperty("unchecked");
    // The one whose record can't be read still answers, with nothing of the site's.
    expect((await ask(`/albums/media?id=${broken}`)).status).toBe(200);
  });

  test("lists no galleries where there is no client bucket", async () => {
    vi.stubEnv("CI", "true");
    const { albums, problems } = await json<{ albums: { id: string }[]; problems: string[] }>(
      "/albums",
    );
    expect(albums.find((r) => r.id === ANT)).toMatchObject({ count: 0 });
    expect(albums.some((r) => r.id.startsWith("studio/clients/"))).toBe(false);
    expect(problems).toEqual([expect.stringMatching(/^The client galleries can't be listed: /)]);
  });

  test("serve a cloud picture's thumbnail", async () => {
    putRecord(site, ANT, { kind: "album", next: 2, files: [imageEntry(1)] });
    const thumb = await ask(`/albums/thumb?album=${ANT}&entry=1`);
    expect(thumb.status).toBe(200);
    expect(thumb.headers.get("content-type")).toBe("image/webp");
    expect(await thumb.text()).toBe("webp");
    const again = await ask(`/albums/thumb?album=${ANT}&entry=1`, {
      headers: { "if-none-match": thumb.headers.get("etag") as string },
    });
    expect(again.status).toBe(304);
    expect((await ask(`/albums/thumb?album=${ANT}&entry=7`)).status).toBe(400);
    // With the buckets .env names: here, the local ones, which have no copies, so the picture's
    // blurred preview stands in.
    ctx = { ...ctx, thumbs: { dir: scratch() } };
    const blurred = await ask(`/albums/thumb?album=${ANT}&entry=1`);
    expect(blurred.status).toBe(200);
    expect(blurred.headers.get("content-type")).toBe("image/webp");
    expect((await ask("/albums/thumb?album=studio/clients/lee&entry=p1")).status).toBe(400);
  });

  test("read and write the local settings, refusing a stale write", async () => {
    const { stamp, local: was } = await json<{ stamp: string; local: unknown }>("/local");
    expect(was).toEqual({ albums: { [ANT]: [{ path: pics }] }, timeline: [] });
    const heard = vi.fn<(local: unknown) => void>();
    ctx = { ...ctx, onLocal: heard };
    const other = scratch();
    const put = await ask("/local", {
      method: "PUT",
      body: JSON.stringify({
        local: { ...(was as object), albums: { [ANT]: [{ path: other }] } },
        stamp,
      }),
    });
    expect(put.status).toBe(200);
    const saved = (await put.json()) as { stamp: string; local: { albums: unknown } };
    expect(saved.local.albums).toEqual({ [ANT]: [{ path: other }] });
    expect(saved.stamp).not.toBe(stamp);
    expect(heard).toHaveBeenCalledWith(saved.local);
    expect(news).toContainEqual({ type: "library" });
    const stale = await ask("/local", {
      method: "PUT",
      body: JSON.stringify({ local: was, stamp }),
    });
    expect(stale.status).toBe(400);
    expect(((await stale.json()) as { error: string }).error).toContain("changed since");
    // A file read by any route is checked too.
    expect((await ask("/local", { method: "PUT", body: "{}" })).status).toBe(400);
    expect((await json<{ waits: unknown }>("/local")).waits).toBeNull();
  });

  test("hold the folder settings while the old ones wait on a folder, then move them", async () => {
    const d = scratch();
    const here = join(d, "Here");
    const gone = join(d, "Drive");
    mkdirSync(here);
    const env = join(d, ".env");
    writeFileSync(env, `MEDIA_LIBRARY="${here}:${gone}"\n`);
    const fresh = join(d, "settings.yaml");
    const heard = vi.fn<(local: unknown) => void>();
    const move = (without: boolean) =>
      ask("/local/move", { method: "POST", body: JSON.stringify({ without }) });
    // With settings named by MEDIA_LOCAL, nothing moves from .env.
    expect(((await (await move(true)).json()) as { error: string }).error).toBe(
      "there are no old folder settings to move",
    );
    ctx = { ...ctx, localFile: fresh, envFile: env, onLocal: heard };
    const read = await json<{ waits: string[]; stamp: string; local: unknown }>("/local");
    expect(read.waits).toEqual([gone]);
    // Saving now would make the file, and the old settings would never move.
    const put = await ask("/local", {
      method: "PUT",
      body: JSON.stringify({ local: read.local, stamp: read.stamp }),
    });
    expect(((await put.json()) as { error: string }).error).toContain("haven't moved yet");
    const waits = await move(false);
    expect(waits.status).toBe(400);
    expect(((await waits.json()) as { error: string }).error).toBe(
      `these folders aren't here yet: ${gone}. Plug them in, or move without them`,
    );
    const moved = (await (await move(true)).json()) as { dropped: string[] };
    expect(moved.dropped[0]).toContain(`${gone}: wasn't plugged in`);
    expect(heard).toHaveBeenCalled();
    expect(news).toContainEqual({ type: "library" });
    expect((await json<{ waits: unknown }>("/local")).waits).toBeNull();
    expect(((await (await move(true)).json()) as { error: string }).error).toBe(
      "there are no old folder settings to move",
    );
  });
});

describe("a film's address", { tags: ["smoke"] }, () => {
  test("from the media host, or none where this machine names no host", () => {
    const host = { url: (key: string) => `https://media.test/${key}` } as Storage;
    expect(filmUrlOf({ media: () => host })?.("a/b.mp4")).toBe("https://media.test/a/b.mp4");
    expect(
      filmUrlOf({
        media: () => {
          throw new Error("PUBLIC_MEDIA_BASE is not set");
        },
      }),
    ).toBeUndefined();
  });
});

// The held edits' routes, as the panel asks them: one album's, written over its version, and how
// many each album holds.
const EDIT = { title: "Words of a.jpg", edit: { files: ["/f/a.jpg"], set: { alt: "Ice" } } };

/** Asks a held edits route, giving its status and what it answers. */
const heldAsk = async (path: string, method = "GET", body?: unknown) => {
  const res = await ask(path, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
};

describe("held edits' routes", { tags: ["sanity"] }, () => {
  test("kept over their version, refused over an older one, and counted by album", async () => {
    expect((await heldAsk("/held/all")).json).toEqual({});
    const first = await heldAsk("/held", "PUT", {
      album: ANT,
      held: [EDIT],
      carried: [],
      over: "",
    });
    expect(first).toMatchObject({ status: 200, json: { kept: true } });
    const late = await heldAsk("/held", "PUT", { album: ANT, held: [], carried: [], over: "" });
    expect(late).toMatchObject({ status: 409, json: { held: [EDIT] } });
    expect((await heldAsk(`/held?album=${encodeURIComponent(ANT)}`)).json).toMatchObject({
      held: [EDIT],
    });
    expect((await heldAsk("/held/all")).json).toEqual({ [ANT]: 1 });
  });

  test("an album typed with a slash at an end is the same album", async () => {
    const typed = `/${ANT}/`;
    expect(
      (await heldAsk("/held", "PUT", { album: typed, held: [EDIT], carried: [], over: "" })).status,
    ).toBe(200);
    expect((await heldAsk(`/held?album=${encodeURIComponent(ANT)}`)).json).toMatchObject({
      held: [EDIT],
    });
    expect((await heldAsk("/held/all")).json).toEqual({ [ANT]: 1 });
    // Its history and waiting edits are read under the one name too.
    expect((await heldAsk(`/cloud-edit/waiting?album=${encodeURIComponent(typed)}`)).status).toBe(
      200,
    );
    expect((await heldAsk(`/history?album=${encodeURIComponent("not/an/album")}`)).status).toBe(
      400,
    );
  });

  test("an edit a sync couldn't read is passed over and counted; a page that is none is refused", async () => {
    const put = (held: unknown[], album = ANT) =>
      heldAsk("/held", "PUT", { album, held, carried: [], over: "" });
    for (const bad of [
      { title: "No edit" },
      { title: "Not an edit", edit: "words" },
      { title: "No files", edit: { set: { alt: "Ice" } } },
      { title: "An unknown fact", edit: { files: ["/f/a.jpg"], set: { shade: "blue" } } },
      { title: "A fact that is no words", edit: { files: ["/f/a.jpg"], set: { alt: 3 } } },
    ])
      // oxlint-disable-next-line no-await-in-loop -- one request after another
      expect(await put([bad])).toEqual({
        status: 200,
        json: { kept: true, version: "", passed: 1 },
      });
    expect((await put([EDIT], "../outside")).status).toBe(400);
    expect((await heldAsk(`/held?album=${encodeURIComponent("../outside")}`)).status).toBe(400);
    expect((await heldAsk("/held/all")).json).toEqual({});
    // What the page keeps beside the edit passes: an edit made on the site, waiting, has no files.
    const waiting = { title: "Waiting", waiting: "w1", edit: { files: [], cloud: { alt: "Ice" } } };
    expect((await put([EDIT, waiting])).status).toBe(200);
    // A list kept by an older version, with one odd entry among its edits, saves again without it.
    const over = String((await heldAsk(`/held?album=${encodeURIComponent(ANT)}`)).json["version"]);
    const again = await heldAsk("/held", "PUT", {
      album: ANT,
      held: [EDIT, { title: "Old", edit: "words" }],
      carried: [],
      over,
    });
    expect(again).toMatchObject({ status: 200, json: { kept: true, passed: 1 } });
    expect((await heldAsk(`/held?album=${encodeURIComponent(ANT)}`)).json["held"]).toEqual([EDIT]);
  });

  test("a list that isn't one is refused, and an empty one over its version clears the album", async () => {
    const whole = { album: ANT, held: [EDIT], carried: [], over: "" };
    const bad = [
      { ...whole, album: "" },
      { ...whole, held: "all" },
      { ...whole, carried: undefined },
      { ...whole, over: 3 },
      { album: ANT },
    ];
    const refused = await Promise.all(bad.map((body) => heldAsk("/held", "PUT", body)));
    expect(refused.map((r) => r.status)).toEqual([400, 400, 400, 400, 400]);
    expect((await heldAsk("/held?album=")).status).toBe(400);
    expect((await heldAsk("/held/all")).json).toEqual({});
    expect((await heldAsk("/held", "PUT", whole)).status).toBe(200);
    const over = String((await heldAsk(`/held?album=${encodeURIComponent(ANT)}`)).json["version"]);
    const cleared = await heldAsk("/held", "PUT", { album: ANT, held: [], carried: [], over });
    expect(cleared).toMatchObject({ status: 200, json: { kept: true } });
    expect((await heldAsk(`/held?album=${encodeURIComponent(ANT)}`)).json["held"]).toEqual([]);
    expect((await heldAsk("/held/all")).json).toEqual({});
  });
});
