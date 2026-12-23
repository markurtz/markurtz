// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The media host as the dev site sees it: staged copies from this machine, the rest sent on to the
// real host, at 127.0.0.1 only.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { Hono } from "hono";
import {
  hostOf,
  localBase,
  MEDIA_HOST,
  mediaApiOf,
  partsOf,
  STAGED_DIR,
} from "../../../src/site/media.ts";
import { scratch } from "../../helpers/media.ts";

const PORT = 5196;

/** The routes as manage mounts them, with one staged picture and one staged PDF. */
const routes = () => {
  const staged = scratch();
  mkdirSync(join(staged, "studio/albums/x/01"), { recursive: true });
  writeFileSync(join(staged, "studio/albums/x/01/480-abcd1234.webp"), "webp");
  writeFileSync(join(staged, "studio/albums/x/01/Plans.PDF"), "pdf");
  writeFileSync(join(staged, "studio/albums/x/01/notes"), "?");
  return new Hono().route(
    "/_manage/media",
    mediaApiOf({ port: PORT, staged, host: "https://media.example/" }),
  );
};

const get = (path: string, host = `127.0.0.1:${PORT}`) =>
  routes().request(path, { headers: { host } });

describe("the dev site's media", { tags: ["smoke"] }, () => {
  test("serves a staged copy from this machine, by its type, never cached", async () => {
    const res = await get("/_manage/media/studio/albums/x/01/480-abcd1234.webp");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("webp");
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("no-store");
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
    expect(partsOf("a/b")).toEqual(["a", "b"]);
    expect(partsOf("a\\b")).toBeUndefined();
  });

  test("the real host is .env's, with its slash, else the site's", () => {
    expect(hostOf({})).toBe(MEDIA_HOST);
    expect(hostOf({ PUBLIC_MEDIA_BASE: " https://m.example " })).toBe("https://m.example/");
    expect(hostOf({ PUBLIC_MEDIA_BASE: "https://m.example/x/" })).toBe("https://m.example/x/");
    expect(hostOf()).toMatch(/\/$/);
    expect(localBase(5180)).toBe("http://127.0.0.1:5180/_manage/media/");
    expect(STAGED_DIR).toMatch(/tools\/manage\/\.local\/staged$/);
    // The same host the site itself names (siteConfig.media).
    const config = readFileSync(
      join(import.meta.dirname, "../../../../../apps/web/src/site.config.ts"),
      "utf8",
    );
    expect(config).toContain(`media: "${MEDIA_HOST}"`);
  });
});
