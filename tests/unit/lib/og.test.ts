// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
// A real file missing from the media host (media plan N-024, check N-091): the deploy build fails,
// and every other build shows the placeholder without calling the host (test pass N-051).
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { DEPLOY_BUILD } from "../../../src/lib/config";
import sharp from "sharp";
import { PLACEHOLDER_FILE, localPhotoFile } from "../../../src/lib/assets";
import { MEDIA_BASE } from "../../../src/lib/config";
import { content } from "../../../src/lib/content";
import {
  checkMedia,
  loadSource,
  OG,
  ogImage,
  ogKeys,
  ogSource,
  remoteMediaFiles,
} from "../../../src/lib/og";
import { http, HttpResponse } from "msw";
import { buildFilm } from "../../helpers/builders";
import { captureConsole } from "../../helpers/console";
import { withRecords } from "../../helpers/content";
import { server } from "../../helpers/setup";

const answer =
  (status: number): typeof fetch =>
  async () =>
    new Response(status === 200 ? new Uint8Array([1, 2, 3]) : null, { status });
const offline: typeof fetch = async () => {
  throw new TypeError("fetch failed");
};
/** A media host with only a/480-00000000.webp on it. */
const there: typeof fetch = async (input) =>
  new Response(null, { status: String(input).endsWith("a/480-00000000.webp") ? 200 : 404 });
const PHOTO_URL = "https://media.test/studio/antarctica/02/2400-3fa9c2e1.webp";

describe("a missing media file (media N-091)", { tags: ["sanity"] }, () => {
  test("a test build is not the deploy build", () => {
    expect(DEPLOY_BUILD).toBe(false);
  });

  test("the deploy build fails on a missing file, or on no answer", async () => {
    await expect(
      loadSource({ url: PHOTO_URL }, { strict: true, fetcher: answer(404) }),
    ).rejects.toThrow(/missing from the media host \(404\).*deploy build/);
    await expect(
      loadSource({ url: PHOTO_URL }, { strict: true, fetcher: offline }),
    ).rejects.toThrow(/no answer/);
  });

  test("any other build shows the placeholder and never calls the media host (N-051)", async () => {
    const fetcher = vi.fn<typeof fetch>(answer(200));
    const warn = vi.fn<(message: string) => void>();
    const shown = await Promise.all(
      [PHOTO_URL, "studio/antarctica/02/2400-3fa9c2e1.webp"].map((url) =>
        loadSource({ url }, { strict: false, fetcher, warn }),
      ),
    );
    for (const s of shown) expect(s.toString("utf8")).toContain("<svg");
    expect(fetcher).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    await expect(
      loadSource({ url: "studio/antarctica/02/2400-3fa9c2e1.webp" }, { strict: true }),
    ).rejects.toThrow(/PUBLIC_MEDIA_BASE/);
  });

  test("a file that is there is used", async () => {
    const body = await loadSource({ url: PHOTO_URL }, { strict: true, fetcher: answer(200) });
    expect([...body]).toEqual([1, 2, 3]);
  });

  test("the deploy check names every missing file", async () => {
    const files = ["a/480-00000000.webp", "a/960-00000000.webp", "f/video-00000000.mp4"];
    await expect(
      checkMedia({ strict: true, fetcher: there }, files, "https://media.test/"),
    ).rejects.toThrow("Missing from the media host: a/960-00000000.webp, f/video-00000000.mp4");
    const warn = vi.fn<(message: string) => void>();
    expect(
      await checkMedia({ strict: false, fetcher: there, warn }, files, "https://media.test/"),
    ).toEqual(["a/960-00000000.webp", "f/video-00000000.mp4"]);
    expect(warn).toHaveBeenCalledTimes(1);
    await expect(checkMedia({ strict: true }, files, "")).rejects.toThrow(
      /PUBLIC_MEDIA_BASE is not set/,
    );
  });

  test("placeholders and photos kept in the repo are never checked", () => {
    expect(
      remoteMediaFiles().filter((f) => /^(site\/avatar|studio\/antarctica\/02)\//.test(f)),
    ).toEqual([]);
  });
});

describe("preview sources", { tags: ["sanity"] }, () => {
  const placeholderPhoto = content.media.images.find((i) => i.placeholder)?.key ?? "";
  const real = content.media.images.find((i) => !i.placeholder && !localPhotoFile(i.key));

  test("every page's preview key is listed once, sorted", () => {
    const keys = ogKeys();
    expect(keys).toEqual([...new Set(keys)].toSorted());
    expect(keys.length).toBeGreaterThan(0);
  });

  test.each([
    ["a placeholder photo", placeholderPhoto, { file: PLACEHOLDER_FILE }],
    ["a placeholder film's poster", "studio/antarctica/film-poster", { file: PLACEHOLDER_FILE }],
    ["a photo kept in the repo", "site/avatar", { file: localPhotoFile("site/avatar") }],
  ])("%s comes from a file", (_name, key, want) => {
    expect(ogSource(key)).toEqual(want);
  });

  test("a real photo's preview is cropped from its largest size on the media host", () => {
    expect(real).toBeDefined();
    const r = real as NonNullable<typeof real>;
    expect(ogSource(r.key)).toEqual({
      url: `${MEDIA_BASE}${r.key}/${Math.max(...r.widths)}-${r.version}.webp`,
    });
  });

  test("a real film's preview is its poster on the media host", () => {
    const films = content.media.films as unknown as {
      key: string;
      width: number;
      height: number;
      version?: string;
    }[];
    films.push({ key: "studio/x/film", width: 1, height: 1, version: "0123abcd" });
    onTestFinished(() => {
      films.pop();
    });
    expect(ogSource("studio/x/film-poster")).toEqual({
      url: `${MEDIA_BASE}studio/x/film/poster-0123abcd.jpg`,
    });
  });

  test("a poster key with no film stops, naming it", () => {
    expect(() => ogSource("studio/nowhere/film-poster")).toThrow(
      "No film for the preview studio/nowhere/film-poster in content/media.yaml",
    );
  });

  test("a preview is a 1200×630 JPEG", async () => {
    const jpeg = await ogImage("site/avatar", { strict: false });
    const meta = await sharp(jpeg).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", OG.width, OG.height]);
  });
});

describe("the media check's other cases", { tags: ["sanity"] }, () => {
  test("no files need no check", async () => {
    expect(await checkMedia({ strict: true }, [])).toEqual([]);
  });

  test("with no base, any other build warns on the console and lists every file", async () => {
    const printed = captureConsole();
    expect(await checkMedia({ strict: false }, ["a"], "")).toEqual(["a"]);
    expect(printed.warn[0]).toMatch(/PUBLIC_MEDIA_BASE is not set: showing the placeholder$/);
  });

  test("a host that doesn't answer counts as missing", async () => {
    const warn = vi.fn<(message: string) => void>();
    expect(
      await checkMedia({ strict: false, fetcher: offline, warn }, ["a"], "https://m.test/"),
    ).toEqual(["a"]);
  });
});

describe("the media host through fetch itself", { tags: ["sanity"] }, () => {
  test("with no fetcher given, the deploy build reads the host with fetch", async () => {
    server.use(
      http.get("https://m.example.test/a.webp", () =>
        HttpResponse.arrayBuffer(new Uint8Array([7]).buffer),
      ),
      http.head("https://m.example.test/a.webp", () => new HttpResponse(null, { status: 200 })),
    );
    expect([
      ...(await loadSource({ url: "https://m.example.test/a.webp" }, { strict: true })),
    ]).toEqual([7]);
    expect(await checkMedia({ strict: true }, ["a.webp"], "https://m.example.test/")).toEqual([]);
  });

  test("a real film's video and poster are on the list to check", async () => {
    const og = await withRecords(
      { media: { films: [buildFilm({ key: "studio/x/film" })] } },
      () => import("../../../src/lib/og"),
    );
    expect(og.remoteMediaFiles()).toEqual(
      expect.arrayContaining([
        "studio/x/film/video-0123abcd.mp4",
        "studio/x/film/poster-0123abcd.jpg",
      ]),
    );
  });
});
