// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The media host as the dev site sees it: staged copies from this machine, the rest sent on to the
// real host, at 127.0.0.1 only.
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { Hono } from "hono";
import {
  hostOf,
  pointAtLocal,
  localBase,
  MEDIA_HOST,
  mediaApiOf,
  partsOf,
} from "../../../src/site/media.ts";
import { KEY_COOKIE } from "../../../src/shared/key.ts";
import { scratch } from "../../helpers/media.ts";

const PORT = 5196;
const KEY = "k".repeat(32);

/** The routes as manage mounts them, with one staged picture and one staged PDF. */
const routes = () => {
  const staged = scratch();
  mkdirSync(join(staged, "studio/albums/x/01"), { recursive: true });
  writeFileSync(join(staged, "studio/albums/x/01/480-abcd1234.webp"), "webp");
  writeFileSync(join(staged, "studio/albums/x/01/Plans.PDF"), "pdf");
  writeFileSync(join(staged, "studio/albums/x/01/notes"), "?");
  return new Hono().route(
    "/_manage/media",
    mediaApiOf({ port: PORT, staged, host: "https://media.example/", key: KEY }),
  );
};

const get = (path: string, host = `127.0.0.1:${PORT}`, key = KEY) =>
  routes().request(path, { headers: { host, cookie: `${KEY_COOKIE}=${key}` } });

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
    expect(partsOf("a/b")).toEqual(["a", "b"]);
    expect(partsOf("a\\b")).toBeUndefined();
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
    expect(hostOf({})).toBe(MEDIA_HOST);
    expect(hostOf({ PUBLIC_MEDIA_BASE: " https://m.example " })).toBe("https://m.example/");
    expect(hostOf({ PUBLIC_MEDIA_BASE: "https://m.example/x/" })).toBe("https://m.example/x/");
    expect(hostOf()).toMatch(/\/$/);
    expect(
      hostOf({ MANAGE_MEDIA_BASE: "https://real.example", PUBLIC_MEDIA_BASE: "http://x/" }),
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
