// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The media host as the dev site sees it: staged copies from this machine, the rest sent on to the
// real host, at 127.0.0.1 only.
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { Hono } from "hono";
import { pointAtLocal, localBase, mediaApiOf } from "../../../src/site/media.ts";
import { KEY_COOKIE } from "../../../src/shared/key.ts";
import { scratch } from "../../helpers/media.ts";

const MEDIA_HOST = "https://media.markurtz.com/";

const PORT = 5196;
const KEY = "k".repeat(32);

/** The routes as manage mounts them, with one staged picture and one staged PDF. */
const routes = () => {
  const staged = scratch();
  mkdirSync(join(staged, "studio/albums/x/01"), { recursive: true });
  writeFileSync(join(staged, "studio/albums/x/01/480-abcd1234.webp"), "webp");
  writeFileSync(join(staged, "studio/albums/x/01/Plans.PDF"), "pdf");
  writeFileSync(join(staged, "studio/albums/x/01/notes"), "?");
  writeFileSync(join(staged, "studio/albums/x/01/film.mp4"), "0123456789");
  writeFileSync(join(staged, "studio/albums/x/01/empty.mp4"), "");
  return new Hono().route(
    "/_manage/media",
    mediaApiOf({ port: PORT, staged, host: "https://media.example/", key: KEY }),
  );
};

const get = (
  path: string,
  host = `127.0.0.1:${PORT}`,
  key = KEY,
  more: Record<string, string> = {},
) => routes().request(path, { headers: { host, cookie: `${KEY_COOKIE}=${key}`, ...more } });

/** A staged file asked for with more headers. */
const withHeaders = (file: string, more: Record<string, string>) =>
  get(`/_manage/media/studio/albums/x/01/${file}`, undefined, undefined, more);

describe("the dev site's media base", { tags: ["smoke"] }, () => {
  test("points at the tool through process.env too (a page's downloads read it there), keeping the real one aside", () => {
    const env: NodeJS.ProcessEnv = { PUBLIC_MEDIA_BASE: "https://m.example" };
    expect(pointAtLocal(5180, env)).toBe("https://m.example/");
    expect(env).toEqual({
      PUBLIC_MEDIA_BASE: "http://127.0.0.1:5180/_manage/media/",
      MANAGE_MEDIA_BASE: "https://m.example",
    });
    // Again, as on a restart in the same process: the real base stays.
    expect(pointAtLocal(5181, env)).toBe("https://m.example/");
    expect(env["MANAGE_MEDIA_BASE"]).toBe("https://m.example");
    const bare: NodeJS.ProcessEnv = {};
    expect(pointAtLocal(5180, bare)).toBe(MEDIA_HOST);
    expect(bare).toEqual({ PUBLIC_MEDIA_BASE: "http://127.0.0.1:5180/_manage/media/" });
  });
});

/** The real host the tool points back at, with these variables set. */
const hostFor = (env: NodeJS.ProcessEnv): string => pointAtLocal(5180, env);

describe("the dev site's media", { tags: ["smoke"] }, () => {
  test("serves a staged copy from this machine, by its type, never cached", async () => {
    const res = await get("/_manage/media/studio/albums/x/01/480-abcd1234.webp");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("webp");
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("no-store");
    // The site's own pages may show it; no other site may load it.
    expect(res.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(
      (await get("/_manage/media/studio/albums/x/01/Plans.PDF")).headers.get("content-type"),
    ).toBe("application/pdf");
    expect((await get("/_manage/media/studio/albums/x/01/notes")).headers.get("content-type")).toBe(
      "application/octet-stream",
    );
  });

  test("a film answers the part asked for, so it plays and seeks", async () => {
    const part = await withHeaders("film.mp4", { range: "bytes=2-5" });
    expect(part.status).toBe(206);
    expect(await part.text()).toBe("2345");
    expect(part.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(part.headers.get("accept-ranges")).toBe("bytes");
    expect(part.headers.get("content-type")).toBe("video/mp4");
    const past = await withHeaders("film.mp4", { range: "bytes=10-" });
    expect(past.status).toBe(416);
    expect(past.headers.get("content-range")).toBe("bytes */10");
    // An empty file is an empty answer, with no part to name.
    const none = await get("/_manage/media/studio/albums/x/01/empty.mp4");
    expect([none.status, none.headers.get("content-length")]).toEqual([200, "0"]);
  });

  test("a page of another site on this machine sees nothing, and is not sent on", async () => {
    expect((await withHeaders("480-abcd1234.webp", { "sec-fetch-site": "same-site" })).status).toBe(
      403,
    );
    expect(
      (await withHeaders("480-abcd1234.webp", { origin: "http://localhost:3000" })).status,
    ).toBe(403);
    expect(
      (await withHeaders("480-abcd1234.webp", { "sec-fetch-site": "same-origin" })).status,
    ).toBe(200);
    // An answer that sends the browser on carries the same headers as one that serves.
    const on = await get("/_manage/media/studio/albums/x/02/480-abcd1234.webp");
    expect(on.status).toBe(302);
    expect(on.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(on.headers.get("x-content-type-options")).toBe("nosniff");
    // Mounted under another name, an address with no media part is not found.
    const other = new Hono().route(
      "/staged",
      mediaApiOf({ port: PORT, staged: scratch(), host: "https://media.example/", key: KEY }),
    );
    const res = await other.request("/staged/a.webp", {
      headers: { host: `127.0.0.1:${PORT}`, cookie: `${KEY_COOKIE}=${KEY}` },
    });
    expect(res.status).toBe(404);
  });

  test("sends everything else on to the real host, folders too", async () => {
    const paths = ["studio/albums/x/02/480-abcd1234.webp", "studio/albums/x"];
    const answers = await Promise.all(
      paths.map((path) => get(`/_manage/media/${path}`, `localhost:${PORT}`)),
    );
    for (const [i, path] of paths.entries()) {
      const res = answers[i] as Response;
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe(`https://media.example/${path}`);
    }
  });

  test("answers only at 127.0.0.1, and nothing outside the staging folder", async () => {
    expect((await get("/_manage/media/a.webp", "evil.example")).status).toBe(403);
    expect((await get("/_manage/media/a/.secret")).status).toBe(404);
    expect((await get("/_manage/media/a//b")).status).toBe(404);
    expect((await get("/_manage/media/a/%2e%2e%2f..%2fb")).status).toBe(404);
    // A broken escape is a bad request, not a crash.
    expect((await get("/_manage/media/a/%E0%A4%A")).status).toBe(400);
    expect((await get("/_manage/media/a%5Cb")).status).toBe(404);
  });

  test("asks for this launch's key, staged or not: a page without it sees nothing", async () => {
    const staged = "/_manage/media/studio/albums/x/01/480-abcd1234.webp";
    expect((await get(staged, undefined, "another-launch-key")).status).toBe(403);
    expect((await get("/_manage/media/studio/albums/x/02/a.webp", undefined, "")).status).toBe(403);
    const none = await routes().request(staged, { headers: { host: `127.0.0.1:${PORT}` } });
    expect(none.status).toBe(403);
    expect(await none.text()).toBe("Open the address the Site manager printed when it started.");
  });

  test("a link in the staging folder to a file outside it is not served", async () => {
    const outside = join(scratch(), "secret.webp");
    writeFileSync(outside, "secret");
    const staged = scratch();
    mkdirSync(join(staged, "a"));
    symlinkSync(outside, join(staged, "a", "x.webp"));
    const app = new Hono().route(
      "/_manage/media",
      mediaApiOf({ port: PORT, staged, host: "https://media.example/", key: KEY }),
    );
    const res = await app.request("/_manage/media/a/x.webp", {
      headers: { host: `127.0.0.1:${PORT}`, cookie: `${KEY_COOKIE}=${KEY}` },
    });
    expect(res.status).toBe(404);
  });

  test("a redirect to the real host escapes each part of the key", async () => {
    const res = await get("/_manage/media/studio/a%20b/%3Fq.webp");
    expect(res.headers.get("location")).toBe("https://media.example/studio/a%20b/%3Fq.webp");
  });

  test("the real host is .env's, with its slash, else the site's", () => {
    expect(hostFor({})).toBe(MEDIA_HOST);
    expect(hostFor({ PUBLIC_MEDIA_BASE: " https://m.example " })).toBe("https://m.example/");
    expect(hostFor({ PUBLIC_MEDIA_BASE: "https://m.example/x/" })).toBe("https://m.example/x/");
    expect(
      hostFor({ MANAGE_MEDIA_BASE: "https://real.example", PUBLIC_MEDIA_BASE: "http://x/" }),
    ).toBe("https://real.example/");
    expect(localBase(5180)).toBe("http://127.0.0.1:5180/_manage/media/");
    // The same host the site itself names (siteConfig.media).
    const config = readFileSync(
      join(import.meta.dirname, "../../../../../apps/web/src/site.config.ts"),
      "utf8",
    );
    expect(config).toContain(`media: "${MEDIA_HOST}"`);
  });
});
