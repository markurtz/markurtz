// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A client gallery's details, as the panel reads and writes them: gallery.yaml in the gallery's
// folder, each key changed by itself over the version read, a file changed since refused.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { EMPTY as NO_LOCAL, saveLocal } from "../../../../src/app/albums/local.ts";
import { CachedExifTool, Caches } from "../../../../src/app/cache.ts";
import { Jobs } from "../../../../src/app/jobs.ts";
import { appOf, type AppContext, KEY_COOKIE } from "../../../../src/app/server.ts";
import {
  type GalleryDetails,
  readDetails,
  writeDetails,
} from "../../../../src/site/clients/routes.ts";
import { galleryReader } from "../../../../src/app/status.ts";
import { Gazetteer } from "../../../../src/meta/places.ts";
import { probe } from "../../../../src/sync/make/video.ts";
import { scratch } from "../../../helpers/media.ts";

const LEE = "studio/clients/lee";

let local = "";
let folder = "";
let file = "";
const KEY = "launch-key";
const PORT = 5197;
const HEADERS = {
  host: `127.0.0.1:${PORT}`,
  cookie: `${KEY_COOKIE}=${KEY}`,
  "content-type": "application/json",
};
const caches = new Caches();
const tool = new CachedExifTool(caches);
let api: ReturnType<typeof appOf>;

/** Attaches these folders to Lee's gallery. */
const attach = (...paths: string[]): void =>
  saveLocal({ ...NO_LOCAL, albums: { [LEE]: paths.map((path) => ({ path, skip: [] })) } }, local);

beforeEach(() => {
  const d = scratch();
  local = join(d, "settings.yaml");
  folder = join(d, "Lee wedding");
  file = join(folder, "gallery.yaml");
  mkdirSync(folder);
  saveLocal(NO_LOCAL, local);
  const ctx: AppContext = {
    key: KEY,
    port: PORT,
    mode: { dev: false },
    localFile: local,
    jobs: new Jobs(() => ({ dev: false })),
    scanner: { tool, places: new Gazetteer(tool), probe, gallery: galleryReader(false) },
  };
  api = appOf(ctx);
});

afterAll(async () => {
  await tool.close();
  caches.close();
});

/** Reads Lee's details through the route. */
const read = async (): Promise<GalleryDetails> =>
  (await (
    await api.request(`/api/clients/details?path=${LEE}`, { headers: HEADERS })
  ).json()) as GalleryDetails;

/** Writes Lee's details through the route: the status and the answer. */
const write = async (
  stamp: string,
  set: Record<string, string>,
): Promise<{ status: number; body: GalleryDetails & { error?: string } }> => {
  const res = await api.request("/api/clients/details", {
    method: "PUT",
    headers: HEADERS,
    body: JSON.stringify({ path: LEE, stamp, set }),
  });
  return { status: res.status, body: (await res.json()) as GalleryDetails & { error?: string } };
};

describe("reading a gallery's details", { tags: ["smoke"] }, () => {
  test("with no folder attached, or its drive unplugged, there are none", () => {
    expect(readDetails(local, LEE)).toEqual({ gallery: "lee", here: false, stamp: "none" });
    attach(join(folder, "..", "Unplugged"));
    expect(readDetails(local, LEE)).toEqual({
      gallery: "lee",
      folder: join(folder, "..", "Unplugged"),
      here: false,
      stamp: "none",
    });
  });

  test("from the folder that is here, with only the keys the panel edits", async () => {
    attach(join(folder, "..", "Unplugged"), folder);
    expect(await read()).toEqual({ gallery: "lee", folder, here: true, stamp: "none" });
    writeFileSync(file, "title: Lee and Kim\ndate: 2026-06-14\nintro: {}\n");
    const now = await read();
    expect(now).toMatchObject({ title: "Lee and Kim", date: "2026-06-14", here: true });
    expect(now.stamp).toMatch(/^[0-9a-f]{16}$/);
    expect(now).not.toHaveProperty("intro");
    writeFileSync(file, "");
    expect(await read()).not.toHaveProperty("problem");
  });

  test("says why a file can't be read", () => {
    attach(folder);
    writeFileSync(file, "title: 5\n");
    expect(readDetails(local, LEE).problem).toMatch(/^title: .*string/);
    writeFileSync(file, "title: [\n");
    expect(readDetails(local, LEE).problem).toContain(file);
    // A list or a word is no map of keys: said on the read, and refused on the write.
    for (const text of ["- a\n", "hello\n"]) {
      writeFileSync(file, text);
      const { problem, stamp } = readDetails(local, LEE);
      expect(problem).toBe("gallery.yaml isn't a map of keys");
      expect(() => writeDetails(local, LEE, stamp, { title: "Lee" })).toThrow(
        "gallery.yaml isn't a map of keys: nothing was written",
      );
      expect(readFileSync(file, "utf8")).toBe(text);
    }
  });

  test("of an address that isn't a client gallery is refused", async () => {
    expect(
      (await api.request("/api/clients/details?path=studio/albums/x", { headers: HEADERS })).status,
    ).toBe(400);
  });
});

describe("writing a gallery's details", { tags: ["smoke"] }, () => {
  test("makes gallery.yaml, changes only the keys named, and drops an emptied one", async () => {
    attach(folder);
    const made = await write("none", { title: " Lee and Kim ", place: "Lakeside" });
    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({ title: "Lee and Kim", place: "Lakeside" });
    writeFileSync(file, `${readFileSync(file, "utf8")}# kept\nintro: {}\n`);
    const { stamp } = await read();
    const cleared = await write(stamp, { place: "" });
    expect(cleared.body).not.toHaveProperty("place");
    const text = readFileSync(file, "utf8");
    expect(text).toContain("title: Lee and Kim");
    expect(text).toContain("# kept");
    expect(text).toContain("intro: {}");
  });

  test("writes into an empty file", async () => {
    attach(folder);
    writeFileSync(file, "");
    const { stamp } = await read();
    expect((await write(stamp, { date: "2026-06-14" })).body.date).toBe("2026-06-14");
  });

  test("refuses a file changed since it was read, and answers what it holds now", async () => {
    attach(folder);
    writeFileSync(file, "title: Lee\n");
    const { stamp } = await read();
    writeFileSync(file, "title: Kim\n");
    const moved = await write(stamp, { title: "Lee and Kim" });
    expect(moved.status).toBe(409);
    expect(moved.body.title).toBe("Kim");
    expect(readFileSync(file, "utf8")).toBe("title: Kim\n");
  });

  test("refuses a gallery with no folder, one unplugged, and a value gallery.yaml refuses", async () => {
    expect((await write("none", { title: "Lee" })).body.error).toMatch(/attach its folder first/);
    attach(join(folder, "..", "Unplugged"));
    expect((await write("none", { title: "Lee" })).body.error).toMatch(/isn't plugged in/);
    attach(folder);
    const bad = await write("none", { date: "June" });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/^date: /);
    writeFileSync(file, "color: red\n");
    const { stamp } = await read();
    expect((await write(stamp, { title: "Lee" })).body.error).toMatch(/^gallery\.yaml: /);
    expect(readFileSync(file, "utf8")).toBe("color: red\n");
  });

  test("leaves a key named with no value out", () => {
    attach(folder);
    expect(writeDetails(local, LEE, "none", { title: undefined })).not.toHaveProperty("title");
  });

  test("refuses a key it doesn't edit", async () => {
    attach(folder);
    expect((await write("none", { intro: "x" })).status).toBe(400);
  });
});
