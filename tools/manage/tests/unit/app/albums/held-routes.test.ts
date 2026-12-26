// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The held edits' routes, as the panel asks them: one album's, written over its version, and how
// many each album holds.
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CachedExifTool, Caches } from "../../../../src/app/cache.ts";
import { EMPTY, saveLocal } from "../../../../src/app/albums/local.ts";
import { Jobs } from "../../../../src/app/jobs.ts";
import { appOf, KEY_COOKIE } from "../../../../src/app/server.ts";
import { galleryReader } from "../../../../src/app/status.ts";
import { Gazetteer } from "../../../../src/meta/places.ts";
import { probe } from "../../../../src/sync/make/video.ts";
import { scratch } from "../../../helpers/media.ts";
import { siteCopy } from "../../../helpers/site.ts";

const KEY = "launch-key";
const PORT = 5197;
const caches = new Caches();
const tool = new CachedExifTool(caches);
const ALBUM = "studio/albums/antarctica";
const EDIT = { title: "Words of a.jpg", edit: { files: ["/f/a.jpg"], set: { alt: "Ice" } } };

let app: ReturnType<typeof appOf>;

beforeEach(() => {
  vi.stubEnv("MEDIA_SITE", siteCopy());
  vi.stubEnv("MEDIA_DRIVER", "");
  vi.stubEnv("MEDIA_CLIENT_DIR", scratch());
  const local = join(scratch(), "settings.yaml");
  saveLocal(EMPTY, local);
  app = appOf({
    key: KEY,
    port: PORT,
    mode: { dev: false },
    localFile: local,
    jobs: new Jobs(),
    scanner: { tool, places: new Gazetteer(tool), probe, gallery: galleryReader(false) },
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await tool.close();
  caches.close();
});

/** Asks the app as the panel does. */
const ask = async (path: string, method = "GET", body?: unknown) => {
  const res = await app.request(`/api${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    headers: {
      host: `127.0.0.1:${PORT}`,
      cookie: `${KEY_COOKIE}=${KEY}`,
      "content-type": "application/json",
    },
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
};

describe("held edits' routes", { tags: ["sanity"] }, () => {
  test("kept over their version, refused over an older one, and counted by album", async () => {
    expect((await ask("/held/all")).json).toEqual({});
    const first = await ask("/held", "PUT", { album: ALBUM, held: [EDIT], carried: [], over: "" });
    expect(first).toMatchObject({ status: 200, json: { kept: true } });
    const late = await ask("/held", "PUT", { album: ALBUM, held: [], carried: [], over: "" });
    expect(late).toMatchObject({ status: 409, json: { held: [EDIT] } });
    expect((await ask(`/held?album=${encodeURIComponent(ALBUM)}`)).json).toMatchObject({
      held: [EDIT],
    });
    expect((await ask("/held/all")).json).toEqual({ [ALBUM]: 1 });
  });

  test("an album typed with a slash at an end is the same album", async () => {
    const typed = `/${ALBUM}/`;
    expect(
      (await ask("/held", "PUT", { album: typed, held: [EDIT], carried: [], over: "" })).status,
    ).toBe(200);
    expect((await ask(`/held?album=${encodeURIComponent(ALBUM)}`)).json).toMatchObject({
      held: [EDIT],
    });
    expect((await ask("/held/all")).json).toEqual({ [ALBUM]: 1 });
    // Its history and waiting edits are read under the one name too.
    expect((await ask(`/cloud-edit/waiting?album=${encodeURIComponent(typed)}`)).status).toBe(200);
    expect((await ask(`/history?album=${encodeURIComponent("not/an/album")}`)).status).toBe(400);
  });

  test("an edit a sync couldn't read is passed over and counted; a page that is none is refused", async () => {
    const put = (held: unknown[], album = ALBUM) =>
      ask("/held", "PUT", { album, held, carried: [], over: "" });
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
    expect((await ask(`/held?album=${encodeURIComponent("../outside")}`)).status).toBe(400);
    expect((await ask("/held/all")).json).toEqual({});
    // What the page keeps beside the edit passes: an edit made on the site, waiting, has no files.
    const waiting = { title: "Waiting", waiting: "w1", edit: { files: [], cloud: { alt: "Ice" } } };
    expect((await put([EDIT, waiting])).status).toBe(200);
    // A list kept by an older version, with one odd entry among its edits, saves again without it.
    const over = String((await ask(`/held?album=${encodeURIComponent(ALBUM)}`)).json["version"]);
    const again = await ask("/held", "PUT", {
      album: ALBUM,
      held: [EDIT, { title: "Old", edit: "words" }],
      carried: [],
      over,
    });
    expect(again).toMatchObject({ status: 200, json: { kept: true, passed: 1 } });
    expect((await ask(`/held?album=${encodeURIComponent(ALBUM)}`)).json["held"]).toEqual([EDIT]);
  });
});
