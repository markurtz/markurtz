// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The places routes through the app: towns by name and nearest a point, a place's zone, Fill
// places as a job, the location history, and the country outlines. Nothing is written.
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { EMPTY, saveLocal } from "../../../../src/app/albums/local.ts";
import { CachedExifTool, Caches } from "../../../../src/app/cache.ts";
import { Jobs } from "../../../../src/app/jobs.ts";
import { COUNTRIES, countriesOf } from "../../../../src/app/places/routes.ts";
import { appOf, type AppContext, KEY_COOKIE } from "../../../../src/app/server.ts";
import { galleryReader } from "../../../../src/app/status.ts";
import { Gazetteer } from "../../../../src/meta/places.ts";
import { probe } from "../../../../src/sync/make/video.ts";
import { CAMERA, FIXTURES, photo, scratch } from "../../../helpers/media.ts";

const KEY = "launch-key";
const PORT = 5199;
const caches = new Caches();
const tool = new CachedExifTool(caches);
const ANT = "studio/albums/antarctica";

let site = "";
let pics = "";
let local = "";
let ctx: AppContext;

/** Writes the local settings, with these Timeline files. */
const settings = (timeline: string[] = []): void =>
  saveLocal({ ...EMPTY, albums: { [ANT]: [{ path: pics }] }, timeline }, local);

beforeEach(() => {
  site = scratch();
  vi.stubEnv("MEDIA_SITE", site);
  const d = scratch();
  pics = join(d, "Antarctica");
  mkdirSync(pics);
  local = join(d, "settings.yaml");
  settings();
  ctx = {
    key: KEY,
    port: PORT,
    mode: { dev: false },
    localFile: local,
    jobs: new Jobs(),
    scanner: { tool, places: new Gazetteer(tool), probe, gallery: galleryReader(false) },
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await tool.close();
  caches.close();
});

/** Asks the app as the page does, and reads its JSON. */
const ask = async (path: string, body?: unknown, method = "POST") => {
  const res = await appOf(ctx).request(`/api${path}`, {
    ...(body === undefined ? {} : { method, body: JSON.stringify(body) }),
    headers: {
      host: `127.0.0.1:${PORT}`,
      cookie: `${KEY_COOKIE}=${KEY}`,
      "content-type": "application/json",
    },
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
};

/** A square outline around a point, as the site keeps one. */
const square = (n: string, lat: number, lon: number) => ({
  n,
  p: [
    [
      [lon - 5, lat - 5],
      [lon + 5, lat - 5],
      [lon + 5, lat + 5],
      [lon - 5, lat + 5],
    ],
  ],
});

describe("finding and naming places", { tags: ["smoke"], timeout: 60_000 }, () => {
  beforeEach(() => {
    mkdirSync(join(site, "src/assets/map"), { recursive: true });
    writeFileSync(
      join(site, COUNTRIES),
      JSON.stringify([square("Antarctica", -65, -60), square("Nowhere Land", 40, 40)]),
    );
  });

  test("search finds remembered places and regions offline, and the service's when asked", async () => {
    expect((await ask("/places/search?q=antar")).json).toEqual({
      places: [{ kind: "region", name: "Antarctica", lat: -65, lon: -60 }],
    });
    // A place set by hand is remembered, and found first after.
    expect(
      (
        await ask("/places/remember", {
          name: "Neko Harbor",
          lat: -64.84,
          lon: -62.53,
          country: "Antarctica",
        })
      ).json,
    ).toEqual({ ok: true });
    const found = (await ask("/places/search?q=neko")).json["places"] as { name: string }[];
    expect(found[0]).toMatchObject({ kind: "yours", name: "Neko Harbor", country: "Antarctica" });
    expect((await ask("/places/yours")).json["places"]).toMatchObject([{ name: "Neko Harbor" }]);
    // A place set with its town, state and country code comes back whole when picked again.
    expect(
      (
        await ask("/places/remember", {
          name: "The pier",
          lat: -54.8,
          lon: -68.3,
          town: "Ushuaia",
          state: "Tierra del Fuego",
          country: "Argentina",
          countryCode: "AR",
        })
      ).json,
    ).toEqual({ ok: true });
    expect((await ask("/places/yours")).json["places"]).toMatchObject([
      { name: "The pier", town: "Ushuaia", state: "Tierra del Fuego", countryCode: "AR" },
      { name: "Neko Harbor" },
    ]);
    expect(
      (await ask("/places/remember", { name: "x", lat: 0, lon: 0, countryCode: "ARG" })).status,
    ).toBe(400);
    // The site's pins find a named place the same way.
    expect(await ctx.scanner.places.located("Neko Harbor")).toEqual({
      at: { lat: -64.84, lon: -62.53 },
    });
    // Asking the service without an account says why, and still gives what is here.
    expect((await ask("/places/search?q=neko&online=1")).json).toMatchObject({
      places: [{ name: "Neko Harbor" }],
      offline: "off",
    });
    expect((await ask("/places/search?q=" + "x".repeat(201))).status).toBe(400);
  });

  test("a point's name: offline, a town within 25 km, else the outline it is in", async () => {
    expect((await ask("/places/near?lat=-54.8&lon=-68.3")).json).toMatchObject({
      name: { town: "Ushuaia", source: "town", later: true },
      town: { town: "Ushuaia" },
    });
    // 1,100 km from Puerto Williams: never a town that far, but Antarctica.
    expect((await ask("/places/near?lat=-64.84&lon=-62.53")).json).toEqual({
      name: {
        country: "Antarctica",
        at: { lat: -64.84, lon: -62.53 },
        source: "outline",
        later: true,
      },
      town: null,
      region: "Antarctica",
    });
  });

  test("the online setting isn't saved while the old folder settings wait to move", async () => {
    const d = scratch();
    const env = join(d, ".env");
    writeFileSync(env, `MEDIA_LIBRARY="${join(d, "Drive")}"\n`);
    const fresh = join(d, "fresh.yaml");
    ctx = { ...ctx, localFile: fresh, envFile: env };
    const put = await ask("/places/online", { off: true }, "PUT");
    expect(put.status).toBe(400);
    expect(put.json["error"]).toContain("haven't moved yet");
    // The settings file isn't made, so the old settings can still move.
    expect(existsSync(fresh)).toBe(false);
  });

  test("the online setting: an account name in the local settings, and off", async () => {
    expect((await ask("/places/online")).json).toMatchObject({
      state: "off",
      account: null,
      off: false,
    });
    expect((await ask("/places/online", { off: true }, "PUT")).json).toMatchObject({
      account: null,
      off: true,
    });
    expect((await ask("/places/online", { account: "mark-site" }, "PUT")).json).toMatchObject({
      account: "mark-site",
    });
    expect((await ask("/places/online", { off: true }, "PUT")).json).toMatchObject({
      account: "mark-site",
      off: true,
    });
    expect((await ask("/places/online", { account: "no spaces" }, "PUT")).status).toBe(400);
    expect((await ask("/places/online", { account: null, off: false }, "PUT")).json).toMatchObject({
      account: null,
      off: false,
    });
  });
});

describe("the places routes", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("find towns by name and nearest a point", async () => {
    expect((await ask("/places/town?q=Ushuaia")).json["town"]).toMatchObject({ town: "Ushuaia" });
    expect((await ask("/places/town?q=Nowhereville,ZZ")).json).toEqual({ town: null });
    expect((await ask("/places/town?q=")).status).toBe(400);
    expect((await ask("/places/near?lat=-54.8&lon=-68.3")).json["town"]).toMatchObject({
      town: "Ushuaia",
      country: "Argentina",
    });
    expect((await ask("/places/near?lat=-91&lon=0")).status).toBe(400);
  });

  test("give each place's zone on its day, none where no zone is known", async () => {
    const real = ctx.scanner.places;
    // A point no town is near.
    const places = {
      nearest: (p: { lat: number; lon: number }) =>
        p.lat === 0 ? Promise.resolve(undefined) : real.nearest(p),
    } as unknown as Gazetteer;
    ctx = { ...ctx, scanner: { ...ctx.scanner, places } };
    const { json } = await ask("/places/zones", {
      points: [
        { lat: -54.8, lon: -68.3, taken: "2024-12-24 10:00:00" },
        { lat: 48.85, lon: 2.35, taken: "2024-07-01T10:00:00" },
        { lat: 0, lon: -160, taken: "2024-07-01 10:00:00" },
        // A zone known reads the place's at that moment; one in another form is left out.
        { lat: 48.85, lon: 2.35, taken: "2024-07-01 10:00:00", zone: "+02:00" },
        { lat: 48.85, lon: 2.35, taken: "2024-07-01 10:00:00", zone: "UTC+2" },
      ],
    });
    expect(json["zones"]).toEqual(["-03:00", "+02:00", null, "+02:00", "+02:00"]);
    expect(json["names"]).toEqual([
      "America/Argentina/Ushuaia",
      "Europe/Paris",
      null,
      "Europe/Paris",
      "Europe/Paris",
    ]);
    expect((await ask("/places/zones", { points: [] })).status).toBe(400);
  });

  test("Fill places runs as a job over the album's files, and refuses others", async () => {
    const placed = await photo(pics, "IMG_0100.jpg", {
      ...CAMERA,
      "ExifIFD:DateTimeOriginal": "2024:12:24 08:00:00",
      "GPS:GPSLatitude": 54.8,
      "GPS:GPSLatitudeRef": "S",
      "GPS:GPSLongitude": 68.3,
      "GPS:GPSLongitudeRef": "W",
    });
    const near = await photo(
      pics,
      "IMG_0101.jpg",
      { ...CAMERA, "ExifIFD:DateTimeOriginal": "2024:12:24 08:05:00" },
      { color: "#101010" },
    );
    settings([join(FIXTURES, "track.gpx")]);
    const { json } = await ask("/places/fill", {
      kind: "places",
      targets: [[near]],
      context: [placed],
    });
    expect(json["suggestions"]).toEqual([
      expect.objectContaining({ target: 0, set: expect.objectContaining({ town: "Ushuaia" }) }),
    ]);
    expect(ctx.jobs.list()[0]).toMatchObject({ title: "Fill places for 1 picture", state: "done" });
    // A place set by hand on a file, not yet written, is taken as the file's.
    const hand = await ask("/places/fill", {
      kind: "places",
      targets: [[near]],
      known: [{ file: near, set: { lat: "-60", lon: "-45", town: "Signy" } }],
    });
    expect(hand.json["suggestions"]).toEqual([]);
    expect(
      (
        await ask("/places/fill", {
          kind: "places",
          targets: [[near]],
          known: [{ file: "/etc/passwd", set: {} }],
        })
      ).status,
    ).toBe(400);
    const two = await ask("/places/fill", { kind: "all", targets: [[near], [placed]] });
    expect(two.status).toBe(200);
    expect(ctx.jobs.list()[0]).toMatchObject({ title: "Fill in for 2 pictures" });
    expect((await ask("/places/fill", { kind: "places", targets: [["/etc/passwd"]] })).status).toBe(
      400,
    );
    // One history file that is away leaves the others to fill from, and is named.
    settings([join(pics, "gone.json"), join(FIXTURES, "track.gpx")]);
    const some = await ask("/places/fill", {
      kind: "places",
      targets: [[near]],
      context: [placed],
    });
    expect(some.status).toBe(200);
    expect(some.json["suggestions"]).toHaveLength(1);
    expect(some.json["unread"]).toEqual([expect.stringMatching(/is its drive connected/)]);
    settings([join(pics, "gone.json")]);
    const none = await ask("/places/fill", { kind: "places", targets: [[near]] });
    expect(none.status).toBe(400);
    expect(none.json).toEqual({ error: expect.stringMatching(/is its drive connected/) });
  });

  test("the location history as a path, and whether a Timeline file is named", async () => {
    const from = Date.UTC(2024, 11, 24, 12);
    const to = Date.UTC(2024, 11, 24, 15);
    const none = { timeline: false, points: [], zones: [], skipped: 0, unread: [] };
    expect((await ask("/places/path")).json).toEqual(none);
    expect((await ask(`/places/path?from=${from}&to=${to}`)).json).toEqual(none);
    settings([join(FIXTURES, "track.gpx")]);
    expect((await ask("/places/path")).json).toEqual({ ...none, timeline: true });
    const { json } = await ask(`/places/path?from=${from}&to=${to}`);
    expect(json["timeline"]).toBe(true);
    expect((json["points"] as unknown[]).length).toBeGreaterThan(0);
    expect(json["unread"]).toEqual([]);
    expect((await ask(`/places/path?from=${to}&to=${from}`)).status).toBe(400);
    // A file that doesn't read leaves the others' path and is named; with none read, it fails.
    const bad = join(FIXTURES, "IMG_0001.xmp");
    settings([bad, join(FIXTURES, "track.gpx")]);
    const some = (await ask(`/places/path?from=${from}&to=${to}`)).json;
    expect((some["points"] as unknown[]).length).toBeGreaterThan(0);
    expect(some["unread"]).toEqual([expect.stringContaining("IMG_0001.xmp")]);
    settings([bad]);
    const noneRead = await ask(`/places/path?from=${from}&to=${to}`);
    expect(noneRead.status).toBe(400);
    expect(noneRead.json["error"]).toEqual(expect.stringContaining("IMG_0001.xmp"));
  });

  test("the country outlines, from the site, and none when it has none", async () => {
    expect((await ask("/places/countries")).json).toEqual({
      type: "FeatureCollection",
      features: [],
    });
    mkdirSync(join(site, "src/assets/map"), { recursive: true });
    writeFileSync(
      join(site, COUNTRIES),
      JSON.stringify([
        {
          n: "Nowhere",
          p: [
            [
              [0, 0],
              [1, 0],
              [1, 1],
            ],
          ],
        },
      ]),
    );
    // Read once a launch: a new app reads the file.
    const { json } = await ask("/places/countries");
    expect(json["features"]).toEqual([
      expect.objectContaining({
        properties: { name: "Nowhere" },
        geometry: {
          type: "MultiPolygon",
          coordinates: [
            [
              [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 0],
              ],
            ],
          ],
        },
      }),
    ]);
  });

  test("the country outlines are read once a launch: the app running keeps what it read", async () => {
    const app = appOf(ctx);
    const read = async (): Promise<unknown> => {
      const res = await app.request("/api/places/countries", {
        headers: { host: `127.0.0.1:${PORT}`, cookie: `${KEY_COOKIE}=${KEY}` },
      });
      expect(res.headers.get("cache-control")).toBe("max-age=86400");
      return ((await res.json()) as { features: { properties: unknown }[] }).features.map(
        (f) => f.properties,
      );
    };
    mkdirSync(join(site, "src/assets/map"), { recursive: true });
    writeFileSync(join(site, COUNTRIES), JSON.stringify([{ n: "First", p: [] }]));
    expect(await read()).toEqual([{ name: "First" }]);
    writeFileSync(join(site, COUNTRIES), JSON.stringify([{ n: "Second", p: [] }]));
    expect(await read()).toEqual([{ name: "First" }]);
    rmSync(join(site, COUNTRIES));
    expect(await read()).toEqual([{ name: "First" }]);
  });

  test("outlines keep a ring that is already closed as it is", () => {
    const ring = [
      [0, 0],
      [1, 0],
      [0, 0],
    ] as [number, number][];
    expect(countriesOf([{ n: "A", p: [ring] }]).features[0]?.geometry.coordinates).toEqual([
      [ring],
    ]);
    expect(countriesOf([{ n: "B", p: [[]] }]).features[0]?.geometry.coordinates).toEqual([[[]]]);
  });
});
