// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The app's server: who it lets in, and the API the page calls.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CachedExifTool, Caches } from "../../../src/app/cache.ts";
import { Jobs } from "../../../src/app/jobs.ts";
import {
  appOf,
  type AppContext,
  inLibrary,
  KEY_COOKIE,
  ownPage,
  PICK_SCRIPT,
  pickFolders,
  treeOf,
} from "../../../src/app/server.ts";
import { galleryReader } from "../../../src/app/status.ts";
import { InputError } from "../../../src/shared/job.ts";
import { Gazetteer } from "../../../src/meta/places.ts";
import { probe } from "../../../src/sync/make/video.ts";
import { photo, scratch } from "../../helpers/media.ts";
import { siteCopy } from "../../helpers/site.ts";

const KEY = "launch-key";
const PORT = 5199;
const caches = new Caches();
const tool = new CachedExifTool(caches);

let lib = "";
let env = "";
let ctx: AppContext;

beforeEach(() => {
  vi.stubEnv("MEDIA_SITE", siteCopy());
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
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await tool.close();
  caches.close();
});

/** Asks the app as the page does, with the launch's cookie. */
const ask = (path: string, init: RequestInit = {}, host = `127.0.0.1:${PORT}`) =>
  appOf(ctx).request(path, {
    ...init,
    headers: {
      host,
      cookie: `${KEY_COOKIE}=${KEY}`,
      "content-type": "application/json",
      ...init.headers,
    },
  });

/** What the API answers a call from where the headers say. */
const from = async (headers: Record<string, string>): Promise<number> =>
  (await ask("/api/library", { headers })).status;

describe("who it lets in", { tags: ["smoke"] }, () => {
  test("only this machine's browser with the launch's key", async () => {
    const app = appOf(ctx);
    const res = (path: string, headers: Record<string, string>) => app.request(path, { headers });
    expect((await res("/api/library", { host: "evil.example:5199" })).status).toBe(403);
    expect((await res("/api/library", { host: `127.0.0.1:${PORT}` })).status).toBe(403);
    expect((await res("/?key=other", { host: `127.0.0.1:${PORT}` })).status).toBe(403);
    const opened = await res(`/x?a=1&key=${KEY}`, { host: `localhost:${PORT}` });
    expect(opened.status).toBe(303);
    expect(opened.headers.get("location")).toBe("/x?a=1");
    expect(opened.headers.get("set-cookie")).toMatch(
      new RegExp(`^${KEY_COOKIE}=${KEY}; Path=/; HttpOnly; SameSite=Strict`),
    );
    const twice = await res(`//evil.example/?key=${KEY}`, { host: `localhost:${PORT}` });
    expect(twice.headers.get("location")).toBe("/evil.example/");
    const ok = await ask("/api/library");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("x-frame-options")).toBe("DENY");
    expect(ok.headers.get("access-control-allow-origin")).toBeNull();
  });

  test("answers only its own page's calls", async () => {
    expect(await from({ "sec-fetch-site": "cross-site" })).toBe(403);
    expect(await from({ "sec-fetch-site": "same-site" })).toBe(403);
    expect(await from({ "sec-fetch-site": "same-origin" })).toBe(200);
    expect(await from({ origin: "https://evil.example" })).toBe(403);
    expect(ownPage({ "sec-fetch-site": "none" }, PORT)).toBe(true);
    expect(ownPage({ origin: `http://localhost:${PORT}` }, PORT)).toBe(true);
    expect(ownPage({ origin: `http://127.0.0.1:${PORT}` }, PORT)).toBe(true);
    expect(ownPage({}, PORT)).toBe(true);
  });

  test("serves the page through Vite, or nothing without it", async () => {
    expect((await ask("/")).status).toBe(404);
    const writeHead = vi.fn<(code: number) => { end: () => void }>(() => ({
      end: vi.fn<() => void>(),
    }));
    const page = vi.fn<(req: unknown, res: unknown, next: () => void) => void>((_req, _res, next) =>
      next(),
    );
    ctx = { ...ctx, page };
    const req = new Request(`http://127.0.0.1:${PORT}/`, {
      headers: { host: `127.0.0.1:${PORT}`, cookie: `${KEY_COOKIE}=${KEY}` },
    });
    await appOf(ctx).fetch(req, { incoming: {}, outgoing: { writeHead } });
    expect(page).toHaveBeenCalled();
    expect(writeHead).toHaveBeenCalledWith(404);
  });
});

describe("the API", { tags: ["smoke"], timeout: 30_000 }, () => {
  test("reads and writes the library, and switches to dev", async () => {
    expect(await (await ask("/api/library")).json()).toEqual({
      folders: [lib],
      timeline: [],
      gone: [],
      dev: false,
    });
    const heard = vi.fn<(library: unknown) => void>();
    ctx = { ...ctx, onLibrary: heard };
    const other = scratch();
    const put = await ask("/api/library", {
      method: "PUT",
      body: JSON.stringify({ folders: [lib, other], timeline: [] }),
    });
    expect(put.status).toBe(200);
    expect(heard).toHaveBeenCalledWith({ folders: [lib, other], timeline: [] });
    const bad = await ask("/api/library", {
      method: "PUT",
      body: JSON.stringify({ folders: "x" }),
    });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toContain("folders");
    const missing = await ask("/api/library", {
      method: "PUT",
      body: JSON.stringify({ folders: [join(lib, "none")], timeline: [] }),
    });
    expect(missing.status).toBe(400);
    const nested = await ask("/api/library", {
      method: "PUT",
      body: JSON.stringify({ folders: [lib, join(lib, "trip")], timeline: [] }),
    });
    expect(nested.status).toBe(400);
    expect(((await nested.json()) as { error: string }).error).toContain("inside");
    rmSync(other, { recursive: true });
    expect(((await (await ask("/api/library")).json()) as { gone: string[] }).gone).toEqual([
      other,
    ]);
    expect(((await (await ask("/api/tree")).json()) as unknown[]).length).toBe(1);
    const dev = await ask("/api/dev", { method: "PUT", body: JSON.stringify({ dev: true }) });
    expect(((await dev.json()) as { dev: boolean }).dev).toBe(true);
    expect(ctx.mode.dev).toBe(true);
  });

  test("lists the tree, the items and the galleries", async () => {
    await photo(join(lib, "trip"), "a.jpg");
    writeFileSync(join(lib, "notes.txt"), "");
    mkdirSync(join(lib, ".media-cache"));
    expect(await (await ask("/api/tree")).json()).toEqual([
      {
        root: lib,
        folders: [
          { path: lib, name: "", files: 0 },
          { path: join(lib, "trip"), name: "trip", files: 1 },
        ],
      },
    ]);
    const items = (await (await ask("/api/items")).json()) as {
      items: unknown[];
      galleries: string[];
    };
    expect(items.galleries).toEqual([]);
    vi.stubEnv("CI", "true");
    expect(((await (await ask("/api/items")).json()) as { galleries: string[] }).galleries).toEqual(
      [],
    );
  });

  test("reads a folder of the library as a job, and serves thumbnails", async () => {
    const a = await photo(join(lib, "trip"), "a.jpg", {
      "ExifIFD:DateTimeOriginal": "2024:12:28 09:00:00",
    });
    const view = await ask(`/api/folder?${new URLSearchParams({ path: lib })}`);
    expect(view.status).toBe(200);
    expect(((await view.json()) as { stacks: { id: string }[] }).stacks.map((s) => s.id)).toEqual([
      a,
    ]);
    expect(ctx.jobs.list()[0]).toMatchObject({ title: "Reading pics", state: "done" });
    expect((await ask(`/api/folder?path=${scratch()}`)).status).toBe(400);

    const thumb = await ask(`/api/thumb?${new URLSearchParams({ file: a, size: "thumb" })}`);
    expect(thumb.status).toBe(200);
    expect(thumb.headers.get("content-type")).toBe("image/webp");
    const tag = thumb.headers.get("etag") as string;
    const again = await ask(`/api/thumb?${new URLSearchParams({ file: a, size: "thumb" })}`, {
      headers: { "if-none-match": tag },
    });
    expect(again.status).toBe(304);
    const gone = await ask(
      `/api/thumb?${new URLSearchParams({ file: join(lib, "gone.jpg"), size: "thumb" })}`,
    );
    expect(gone.status).toBe(500);
    expect((await ask(`/api/thumb?${new URLSearchParams({ file: a, size: "huge" })}`)).status).toBe(
      400,
    );
  });

  test("lists and stops jobs, and streams news", async () => {
    expect(await (await ask("/api/jobs")).json()).toEqual([]);
    const stopped = await ask("/api/jobs/9/stop", { method: "POST" });
    expect(stopped.status).toBe(400);
    const running = ctx.jobs.run(
      "Long",
      (job) =>
        new Promise((_done, fail) => {
          job.signal?.addEventListener("abort", () => fail(new Error("stopped")));
        }),
    );
    expect(await (await ask("/api/jobs/1/stop", { method: "POST" })).json()).toEqual({
      stopped: true,
    });
    await expect(running).rejects.toThrow("stopped");

    const leave = new AbortController();
    const events = await ask("/api/events", { signal: leave.signal });
    const reader = (events.body as ReadableStream<Uint8Array>).getReader();
    ctx.jobs.tell({ type: "changed", folder: lib });
    const { value } = await reader.read();
    expect(new TextDecoder().decode(value)).toContain(`"folder":"${lib}"`);
    leave.abort();
    await reader.cancel();
  });
});

describe("choosing folders", { tags: ["smoke"] }, () => {
  test("with macOS's picker, several at once, or not at all elsewhere", async () => {
    await expect(pickFolders("linux")).rejects.toThrow("needs macOS");
    const asked: string[] = [];
    expect(
      await pickFolders("darwin", (script) => {
        asked.push(script);
        return Promise.resolve("/Users/me/Pictures/Iceland/\n/Users/me/Pictures/Egypt/\n\n");
      }),
    ).toEqual(["/Users/me/Pictures/Iceland", "/Users/me/Pictures/Egypt"]);
    expect(asked).toEqual([PICK_SCRIPT]);
    expect(PICK_SCRIPT).toContain("with multiple selections allowed");
    expect(await pickFolders("darwin", () => Promise.resolve("/\n"))).toEqual(["/"]);
    expect(await pickFolders("darwin", () => Promise.reject(new Error("cancelled")))).toEqual([]);
  });

  test("through the API", async () => {
    ctx = { ...ctx, pickFolders: () => Promise.resolve([lib, `${lib}/b`]) };
    expect(await (await ask("/api/pick-folders", { method: "POST" })).json()).toEqual({
      paths: [lib, `${lib}/b`],
    });
    ctx = { ...ctx, pickFolders: () => Promise.resolve([]) };
    expect(await (await ask("/api/pick-folders", { method: "POST" })).json()).toEqual({
      paths: [],
    });
  });
});

describe("paths", { tags: ["smoke"] }, () => {
  test("must be in the library", () => {
    expect(inLibrary(join(lib, "trip"), env)).toBe(join(lib, "trip"));
    expect(inLibrary(lib, env)).toBe(lib);
    expect(() => inLibrary(`${lib}-other`, env)).toThrow(InputError);
    expect(treeOf(join(lib, "trip"))).toEqual([{ path: join(lib, "trip"), name: "", files: 0 }]);
  });
});
