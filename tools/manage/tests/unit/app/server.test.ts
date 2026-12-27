// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The app's server: who it lets in, and the API the page calls.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CachedExifTool, Caches } from "../../../src/app/cache.ts";
import { Jobs } from "../../../src/app/jobs.ts";
import {
  appOf,
  type AppContext,
  inFolders,
  KEY_COOKIE,
  MANAGE_HEADER,
  ownPage,
  workerOf,
} from "../../../src/app/server.ts";
import { type Preview, NotSent } from "../../../src/site/clients/preview.ts";
import { galleryReader } from "../../../src/app/status.ts";
import { isDev } from "../../../src/shared/dev.ts";
import { InputError } from "../../../src/shared/job.ts";
import { Gazetteer } from "../../../src/meta/places.ts";
import { probe } from "../../../src/sync/make/video.ts";
import { fakeProgram } from "../../helpers/program.ts";
import { hdrPhoto, photo, scratch } from "../../helpers/media.ts";
import { siteCopy } from "../../helpers/site.ts";
import { EMPTY, saveLocal } from "../../helpers/settings.ts";

const UNREADABLE_HEADER = "X-Thumb-Unreadable";

const MOST_STREAMS = 8;

/** An album the whole test library is attached to, so the app reads it. */
const WHOLE = "studio/albums/library";

const KEY = "launch-key";
const PORT = 5199;
const caches = new Caches();
const tool = new CachedExifTool(caches);

/** Where the page asks for a film. */
const url = (file: string): string => `/api/film?${new URLSearchParams({ file })}`;

let lib = "";
let local = "";
let ctx: AppContext;

beforeEach(() => {
  vi.stubEnv("MANAGE_SITE", siteCopy());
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
  (await ask("/api/mode", { headers })).status;

describe("who it lets in", { tags: ["smoke"] }, () => {
  test("only this machine's browser with the launch's key", async () => {
    const app = appOf(ctx);
    const res = (path: string, headers: Record<string, string>) => app.request(path, { headers });
    expect((await res("/api/mode", { host: "evil.example:5199" })).status).toBe(403);
    const keyless = await res("/api/mode", { host: `127.0.0.1:${PORT}` });
    expect(keyless.status).toBe(403);
    expect(keyless.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await res("/?key=other", { host: `127.0.0.1:${PORT}` })).status).toBe(403);
    const opened = await res(`/x?a=1&key=${KEY}`, { host: `localhost:${PORT}` });
    expect(opened.status).toBe(303);
    expect(opened.headers.get("location")).toBe("/x?a=1");
    expect(opened.headers.get("set-cookie")).toMatch(
      new RegExp(`^${KEY_COOKIE}=${KEY}; Path=/; HttpOnly; SameSite=Strict`),
    );
    const twice = await res(`//evil.example/?key=${KEY}`, { host: `localhost:${PORT}` });
    expect(twice.headers.get("location")).toBe("/evil.example/");
    const start = await ask("/start");
    expect(start.status).toBe(303);
    expect(start.headers.get("location")).toBe("/");
    const ok = await ask("/api/mode");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("x-frame-options")).toBe("DENY");
    expect(ok.headers.get(MANAGE_HEADER)).toBe("1");
    expect(ok.headers.get("access-control-allow-origin")).toBeNull();
  });

  test("answers only its own page's calls", async () => {
    expect(await from({ "sec-fetch-site": "cross-site" })).toBe(403);
    expect(await from({ "sec-fetch-site": "same-site" })).toBe(403);
    expect(await from({ "sec-fetch-site": "same-origin" })).toBe(200);
    expect(await from({ origin: "https://evil.example" })).toBe(403);
    // The page's own files too: another port can't read them through Vite.
    const files = await ask("/@fs/etc/passwd", {
      headers: { "sec-fetch-site": "same-site" },
    });
    expect(files.status).toBe(403);
    expect(ownPage({ "sec-fetch-site": "none" }, PORT)).toBe(true);
    expect(ownPage({ origin: `http://localhost:${PORT}` }, PORT)).toBe(true);
    expect(ownPage({ origin: `http://127.0.0.1:${PORT}` }, PORT)).toBe(true);
    expect(ownPage({}, PORT)).toBe(true);
  });

  test("answers nothing but its API and the way in", async () => {
    const res = await ask("/");
    expect(res.status).toBe(404);
    expect(res.headers.get("x-frame-options")).toBe("DENY");
  });
});

describe("the API", { tags: ["smoke"], timeout: 30_000 }, () => {
  test("says which host jobs use, and switches to dev", async () => {
    expect(await (await ask("/api/mode")).json()).toEqual({ dev: false });
    const dev = await ask("/api/dev", { method: "PUT", body: JSON.stringify({ dev: true }) });
    expect(await dev.json()).toEqual({ dev: true });
    expect(ctx.mode.dev).toBe(true);
    const bad = await ask("/api/dev", { method: "PUT", body: JSON.stringify({ dev: "yes" }) });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toContain("dev");
  });

  test("with Dev on, Publish and Stage are refused, saying why, and nothing is staged", async () => {
    await ask("/api/dev", { method: "PUT", body: JSON.stringify({ dev: true }) });
    try {
      expect(isDev()).toBe(true);
      const published = await ask("/api/site/publish", { method: "POST", body: "{}" });
      expect(published.status).toBe(400);
      expect(((await published.json()) as { error: string }).error).toBe(
        "Dev is on, and publishing would change the live site, which has no dev copy. Switch Dev off to do it.",
      );
      expect(await (await ask("/api/site/publish")).json()).toEqual({ state: "idle" });
      const where = new URLSearchParams({ address: "/lab/projects/coffee-table/", name: "a.jpg" });
      const staged = await appOf(ctx).request(`/api/site/stage?${where}`, {
        method: "POST",
        body: new Uint8Array([1]),
        headers: { host: `127.0.0.1:${PORT}`, cookie: `${KEY_COOKIE}=${KEY}` },
      });
      expect(staged.status).toBe(400);
      expect(((await staged.json()) as { error: string }).error).toContain(
        "Dev is on, and staging a picture would change the live site",
      );
      expect(existsSync(join(dirname(local), "staged"))).toBe(false);
    } finally {
      await ask("/api/dev", { method: "PUT", body: JSON.stringify({ dev: false }) });
    }
    expect(isDev()).toBe(false);
  });

  test("serves thumbnails of files in its folders only", async () => {
    const a = await photo(join(lib, "trip"), "a.jpg", {
      "ExifIFD:DateTimeOriginal": "2024:12:28 09:00:00",
    });
    const thumb = await ask(`/api/thumb?${new URLSearchParams({ file: a, size: "thumb" })}`);
    expect(thumb.status).toBe(200);
    expect(thumb.headers.get("content-type")).toBe("image/webp");
    const tag = thumb.headers.get("etag") as string;
    const again = await ask(`/api/thumb?${new URLSearchParams({ file: a, size: "thumb" })}`, {
      headers: { "if-none-match": tag },
    });
    expect(again.status).toBe(304);
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const gone = await ask(
      `/api/thumb?${new URLSearchParams({ file: join(lib, "gone.jpg"), size: "thumb" })}`,
    );
    expect(gone.status).toBe(500);
    // A fault of the tool's own is said in the terminal too, with the request it came from.
    expect(warned).toHaveBeenCalledWith(
      "GET /api/thumb failed:",
      expect.objectContaining({ message: expect.any(String) }),
    );
    warned.mockRestore();
    expect((await ask(`/api/thumb?${new URLSearchParams({ file: a, size: "huge" })}`)).status).toBe(
      400,
    );
    const outside = await ask(
      `/api/thumb?${new URLSearchParams({ file: join(scratch(), "x.jpg"), size: "thumb" })}`,
    );
    expect(outside.status).toBe(400);
    // A file that is there and can't be drawn: a stand-in picture, with the reason.
    writeFileSync(join(lib, "empty.jpg"), "");
    writeFileSync(join(lib, "words.jpg"), "not a picture");
    writeFileSync(join(lib, "fake.CR3"), "not a raw");
    for (const name of ["empty.jpg", "words.jpg", "fake.CR3"]) {
      // oxlint-disable-next-line no-await-in-loop -- one file at a time
      const stand = await ask(
        `/api/thumb?${new URLSearchParams({ file: join(lib, name), size: "thumb" })}`,
      );
      expect([name, stand.status]).toEqual([name, 200]);
      expect(stand.headers.get("content-type")).toBe("image/svg+xml");
      expect(stand.headers.get(UNREADABLE_HEADER)).toBe("This file can't be read");
      // oxlint-disable-next-line no-await-in-loop -- one file at a time
      expect(await stand.text()).toMatch(/^<svg .*aria-label="This file can't be read">/);
    }
  });

  test("serves an HDR photo's HDR preview as a JPEG, and refuses one for an SDR photo", async () => {
    const a = await hdrPhoto(join(lib, "trip"), "h.jpg", {});
    const hdr = await ask(`/api/thumb?${new URLSearchParams({ file: a, size: "hdr" })}`);
    expect(hdr.status).toBe(200);
    expect(hdr.headers.get("content-type")).toBe("image/jpeg");
    const b = await photo(join(lib, "trip"), "s.jpg", {});
    expect((await ask(`/api/thumb?${new URLSearchParams({ file: b, size: "hdr" })}`)).status).toBe(
      400,
    );
  });

  test("plays a film a part at a time, and nothing else", async () => {
    mkdirSync(join(lib, "trip"), { recursive: true });
    const film = join(lib, "trip", "clip.MOV");
    writeFileSync(film, "0123456789");
    const whole = await ask(url(film));
    expect(whole.status).toBe(200);
    expect(whole.headers.get("content-type")).toBe("video/quicktime");
    expect(whole.headers.get("accept-ranges")).toBe("bytes");
    expect(await whole.text()).toBe("0123456789");
    const part = await ask(url(film), { headers: { range: "bytes=2-4" } });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 2-4/10");
    expect(await part.text()).toBe("234");
    const tail = await ask(url(film), { headers: { range: "bytes=-3" } });
    expect(await tail.text()).toBe("789");
    const open = await ask(url(film), { headers: { range: "bytes=8-" } });
    expect(await open.text()).toBe("89");
    const bad = await Promise.all(
      ["bytes=20-", "bytes=-", "items=1-2", "bytes=5-2"].map((range) =>
        ask(url(film), { headers: { range } }),
      ),
    );
    expect(bad.map((b) => [b.status, b.headers.get("content-range")])).toEqual(
      Array.from({ length: 4 }, () => [416, "bytes */10"]),
    );
    const still = join(lib, "trip", "a.jpg");
    writeFileSync(still, "x");
    expect((await ask(url(still))).status).toBe(400);
    expect((await ask(url(join(scratch(), "x.mp4")))).status).toBe(400);
    // A folder named like a film is no film to play.
    const folder = join(lib, "trip", "clips.mp4");
    mkdirSync(folder);
    const named = await ask(url(folder));
    expect(named.status).toBe(400);
    expect(await named.json()).toEqual({ error: `${folder} isn't a film` });
    // An empty film is empty; one gone since the scan says so.
    const empty = join(lib, "trip", "empty.mp4");
    writeFileSync(empty, "");
    const none = await ask(url(empty));
    expect([none.status, await none.text()]).toEqual([200, ""]);
    const gone = await ask(url(join(lib, "trip", "gone.mp4")));
    expect(gone.status).toBe(400);
    expect(await gone.text()).toContain("isn't there any more");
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

  test("a quiet stream beats now and then, and only so many are open at once", async () => {
    ctx = { ...ctx, heartbeat: 20 };
    const leave = new AbortController();
    const events = await ask("/api/events", { signal: leave.signal });
    const reader = (events.body as ReadableStream<Uint8Array>).getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toContain("event: beat");
    // The rest of the streams one app keeps; one more is refused while they stay.
    const more = await Promise.all(
      Array.from({ length: MOST_STREAMS - 1 }, () => ask("/api/events", { signal: leave.signal })),
    );
    expect(more.map((r) => r.status)).toEqual(Array(MOST_STREAMS - 1).fill(200));
    const refused = await ask("/api/events");
    expect(refused.status).toBe(429);
    leave.abort();
    await reader.cancel();
    await Promise.all(more.map((r) => r.body?.cancel()));
    // A page that left before its stream began holds no place either.
    await Promise.all(
      Array.from({ length: MOST_STREAMS + 2 }, async () => {
        const left = await Promise.resolve(
          ask("/api/events", { signal: AbortSignal.abort() }),
        ).catch(() => undefined);
        await left?.body?.cancel().catch(() => undefined);
      }),
    );
    // Let go, they make room again.
    await vi.waitFor(async () => {
      const again = await ask("/api/events", { signal: AbortSignal.timeout(50) });
      expect(again.status).toBe(200);
      await again.body?.cancel();
    });
  });
});

const pick = async () => {
  const res = await ask("/api/pick-folders", { method: "POST" });
  return { status: res.status, body: (await res.json()) as { paths?: string[]; error?: string } };
};

describe("choosing folders", { tags: ["smoke"] }, () => {
  test("with macOS's picker, several at once, or not at all elsewhere", async () => {
    ctx = { ...ctx, platform: "linux" };
    expect((await pick()).body.error).toContain("needs macOS");
    ctx = { ...ctx, platform: "darwin" };
    const asked = fakeProgram(
      "osascript",
      "printf '/Users/me/Pictures/Iceland/\\n/Users/me/Pictures/Egypt/\\n\\n'",
    );
    expect((await pick()).body.paths).toEqual([
      "/Users/me/Pictures/Iceland",
      "/Users/me/Pictures/Egypt",
    ]);
    expect(asked()[0]).toMatch(/choose folder .* with multiple selections allowed/);
    fakeProgram("osascript", "printf '/\\n'");
    expect((await pick()).body.paths).toEqual(["/"]);
    fakeProgram("osascript", "echo 'User canceled.' >&2; exit 1");
    expect((await pick()).body.paths).toEqual([]);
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
  test("must be in a folder the local settings name", () => {
    expect(inFolders(join(lib, "trip"), local)).toBe(join(lib, "trip"));
    expect(inFolders(lib, local)).toBe(lib);
    expect(() => inFolders(`${lib}-other`, local)).toThrow(InputError);
  });
});

describe("a client gallery on the dev site", { tags: ["smoke"] }, () => {
  /** A preview that links to one gallery and answers each request with its path. */
  const stand: Preview = {
    answer: async (req) => new Response(`worker ${new URL(req.url).pathname}`),
    forget: () => undefined,
    link: async (gallery) => {
      if (gallery !== "alex-sam") throw new NotSent(`${gallery} has no photos sent yet`);
      return "/studio/clients/#a.b";
    },
  };
  const worker = (path: string, headers: Record<string, string> = {}) =>
    workerOf({ ...ctx, preview: stand }).request(path, {
      headers: { host: `127.0.0.1:${PORT}`, cookie: `${KEY_COOKIE}=${KEY}`, ...headers },
    });

  test("the API makes a preview link, says why it can't, and needs a preview", async () => {
    ctx = { ...ctx, preview: stand };
    const made = await ask("/api/clients/preview", {
      method: "POST",
      body: JSON.stringify({ gallery: "alex-sam" }),
    });
    expect(await made.json()).toEqual({ url: "/studio/clients/#a.b" });
    // Seen as one link: its rights go to the preview.
    const seenAs = vi.spyOn(stand, "link");
    const as = { download: false, shareOne: true, shareSets: false };
    await ask("/api/clients/preview", {
      method: "POST",
      body: JSON.stringify({ gallery: "alex-sam", as }),
    });
    // It runs as a job, which a draft of a gallery not sent yet reports its steps to.
    expect(seenAs).toHaveBeenCalledWith("alex-sam", as, expect.any(Object));
    seenAs.mockRestore();
    const none = await ask("/api/clients/preview", {
      method: "POST",
      body: JSON.stringify({ gallery: "nobody" }),
    });
    expect(none.status).toBe(400);
    expect(await none.json()).toEqual({ error: "nobody has no photos sent yet" });
    // A word that is no gallery's id never reaches the storage or the draft folder.
    const bad = await ask("/api/clients/preview", {
      method: "POST",
      body: JSON.stringify({ gallery: "../lee" }),
    });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toContain("not a gallery's id");
    ctx = { ...ctx, preview: { ...stand, link: () => Promise.reject(new Error("broken")) } };
    const broken = await ask("/api/clients/preview", {
      method: "POST",
      body: JSON.stringify({ gallery: "alex-sam" }),
    });
    expect(broken.status).toBe(500);
    const { preview: _, ...without } = ctx;
    ctx = without;
    const off = await ask("/api/clients/preview", {
      method: "POST",
      body: JSON.stringify({ gallery: "alex-sam" }),
    });
    expect(off.status).toBe(400);
  });

  test("the Worker's addresses answer this machine's browser with the launch's key alone", async () => {
    expect(await (await worker("/clients/api/session")).text()).toBe("worker /clients/api/session");
    expect(await (await worker("/s/a.b")).text()).toBe("worker /s/a.b");
    expect((await worker("/other")).status).toBe(404);
    expect((await worker("/clients/api/session", { cookie: "" })).status).toBe(403);
    expect((await worker("/clients/api/session", { host: "example.com" })).status).toBe(403);
    expect((await worker("/clients/api/session", { "sec-fetch-site": "cross-site" })).status).toBe(
      403,
    );
    const { preview: _, ...without } = ctx;
    const res = await workerOf(without).request("/clients/api/session", {
      headers: { host: `127.0.0.1:${PORT}`, cookie: `${KEY_COOKIE}=${KEY}` },
    });
    expect(res.status).toBe(404);
  });
});
