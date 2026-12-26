// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// A real file missing from the media host: the deploy build fails,
// and every other build shows the placeholder without calling the host.
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { DEPLOY_BUILD } from "../../../src/lib/config";
import sharp from "sharp";
import { placeholderFile } from "../../../src/lib/placeholders";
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
import {
  albumEntry,
  buildFilm,
  buildImage,
  buildRecord,
  buildRecordFile,
  withMedia,
} from "../../helpers/builders";
import { captureConsole } from "@markurtz/testing/console";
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
/** A media host that never answers until the request is aborted. */
const hang: typeof fetch = (_input, init) =>
  new Promise((_resolve, reject) =>
    init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
  );
const PHOTO_URL = "https://media.test/studio/antarctica/02/2400-3fa9c2e1.webp";

describe("a missing media file", { tags: ["sanity"] }, () => {
  test("a test build is not the deploy build", () => {
    expect(DEPLOY_BUILD).toBe(false);
  });

  test("the deploy build fails on a missing file, or on no answer", async () => {
    await expect(
      loadSource({ url: PHOTO_URL }, { strict: true, fetcher: answer(404) }),
    ).rejects.toThrow(/missing from the media host \(404\).*this build needs every real file/);
    await expect(
      loadSource({ url: PHOTO_URL }, { strict: true, fetcher: offline }),
    ).rejects.toThrow(/no answer/);
  });

  test("any other build shows the placeholder and never calls the media host", async () => {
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
    ); // A host with no https:// can't be asked at all: that is said, and no file is fetched.
    await expect(checkMedia({ strict: true, fetcher: there }, files, "/media/")).rejects.toThrow(
      'PUBLIC_MEDIA_BASE ("/media/") is not a web address',
    );
    const asked = vi.fn<typeof fetch>();
    expect(await checkMedia({ strict: false, fetcher: asked, warn }, files, "media/")).toEqual(
      files,
    );
    expect(asked).not.toHaveBeenCalled();
  });

  test("an HDR photo's HDR copies are checked beside its WebPs", () => {
    withMedia({
      images: [buildImage({ key: "studio/hdr-album/01", widths: [480, 960], hdr: true })],
    });
    expect(remoteMediaFiles().filter((f) => f.startsWith("studio/hdr-album/01/"))).toEqual([
      "studio/hdr-album/01/480-0123abcd.webp",
      "studio/hdr-album/01/480-0123abcd-hdr.jpg",
      "studio/hdr-album/01/960-0123abcd.webp",
      "studio/hdr-album/01/960-0123abcd-hdr.jpg",
    ]);
  });

  test("placeholders are never checked", () => {
    expect(
      remoteMediaFiles().filter((f) => /^(site\/coming-soon|studio\/antarctica\/02)\//.test(f)),
    ).toEqual([]);
  });
});

describe("preview sources", { tags: ["sanity"] }, () => {
  const placeholderPhoto = content.media.images.find((i) => i.placeholder)?.key ?? "";
  // A real photo with more than one size as wide as the preview.
  const real = content.media.images.find(
    (i) => !i.placeholder && i.widths.filter((w) => w >= OG.width).length > 1,
  );

  test("every page's preview key is listed once, sorted", () => {
    const keys = ogKeys();
    expect(keys).toEqual([...new Set(keys)].toSorted());
    expect(keys.length).toBeGreaterThan(0);
  });

  test("a placeholder photo comes from its drawing's file", () => {
    expect(ogSource(placeholderPhoto)).toEqual({ file: placeholderFile(placeholderPhoto) });
  });

  test("a placeholder film's poster comes from the film drawing", () => {
    withMedia({ films: [buildFilm({ key: "studio/albums/an-album/film", placeholder: true })] });
    expect(ogSource("studio/albums/an-album/film-poster")).toEqual({
      file: "src/assets/placeholders/film.svg",
    });
  });

  test("a real photo's preview is cropped from its smallest size as wide as the preview", () => {
    expect(real).toBeDefined();
    const r = real as NonNullable<typeof real>;
    const width = r.widths.filter((w) => w >= OG.width).toSorted((a, b) => a - b)[0];
    expect(width).toBe(1600);
    expect(ogSource(r.key)).toEqual({ url: `${MEDIA_BASE}${r.key}/1600-${r.version}.webp` });
  });

  test("a photo with no size as wide as the preview is cropped from its largest", async () => {
    const og = await withRecords(
      {
        studio: [albumEntry("small")],
        media: [
          {
            id: "studio/albums/small",
            data: buildRecord({ files: [buildRecordFile({ widths: [480, 960] })] }),
          },
        ],
      },
      () => import("../../../src/lib/og"),
    );
    expect(og.ogSource("studio/albums/small/01")).toEqual({
      url: `${MEDIA_BASE}studio/albums/small/01/960-0123abcd.webp`,
    });
  });

  test("every preview made from one drawing is encoded once and shared", async () => {
    const og = await withRecords({}, () => import("../../../src/lib/og"));
    const album = await og.ogImage("site/coming-soon", { strict: false });
    expect(await og.ogImage(real?.key ?? "", { strict: false })).toBe(album);
    const build = await og.ogImage("lab/projects/pet-shelf/01", { strict: false });
    expect(build).not.toBe(album);
    expect(await og.ogImage("lab/projects/coffee-table/01", { strict: false })).toBe(build);
  });

  test("a preview whose file could not be read is read again, not kept as a failure", async () => {
    const og = await withRecords({}, () => import("../../../src/lib/og"));
    const elsewhere = vi.spyOn(process, "cwd").mockReturnValue("/nowhere/at/all");
    await expect(og.ogImage("site/coming-soon", { strict: false })).rejects.toThrow(/ENOENT/);
    elsewhere.mockRestore();
    expect((await og.ogImage("site/coming-soon", { strict: false })).length).toBeGreaterThan(0);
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
      "No film for the preview studio/nowhere/film-poster in any media record",
    );
  });

  test("the deploy build crops a real photo's preview from the media host's file", async () => {
    const png = await sharp({
      create: { width: 20, height: 10, channels: 3, background: "#000000" },
    })
      .png()
      .toBuffer();
    const host: typeof fetch = async () => new Response(new Uint8Array(png));
    const jpeg = await ogImage(real?.key ?? "", { strict: true, fetcher: host });
    expect((await sharp(jpeg).metadata()).width).toBe(OG.width);
  });

  test("a preview is a 1200×630 sRGB JPEG", async () => {
    const jpeg = await ogImage(placeholderPhoto, { strict: false });
    const meta = await sharp(jpeg).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", OG.width, OG.height]);
    // Tagged sRGB: the profile's own name, in its description tag.
    expect(meta.icc?.toString("latin1").replaceAll("\0", "")).toMatch(/sRGB/);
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

  test("a request that hangs times out, and the file counts as missing", async () => {
    const warn = vi.fn<(message: string) => void>();
    expect(
      await checkMedia(
        { strict: false, fetcher: hang, warn, timeoutMs: 20 },
        ["a"],
        "https://m.test/",
      ),
    ).toEqual(["a"]);
  });

  test("a few requests run at a time, however many files there are", async () => {
    let open = 0;
    let most = 0;
    const counted: typeof fetch = async () => {
      open++;
      most = Math.max(most, open);
      await new Promise((r) => setTimeout(r, 1));
      open--;
      return new Response(null, { status: 200 });
    };
    const files = Array.from({ length: 40 }, (_, i) => `f${i}`);
    expect(await checkMedia({ strict: true, fetcher: counted }, files, "https://m.test/")).toEqual(
      [],
    );
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThanOrEqual(8);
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

  test("a real film's copies and poster, and each PDF and its cover, are on the list to check", async () => {
    const og = await withRecords({}, () => import("../../../src/lib/og"));
    expect(og.remoteMediaFiles()).toEqual(
      expect.arrayContaining([
        "studio/albums/antarctica/02/video-1080p-5a1c0e2f.mp4",
        "studio/albums/antarctica/02/video-2160p-5a1c0e2f.mp4",
        "studio/albums/antarctica/02/poster-5a1c0e2f.jpg",
        expect.stringMatching(
          /^professional\/research\/bluetooth-occupancy-2016\/01\/[0-9a-f]{8}\/bluetooth-occupancy-dynamics-2016\.pdf$/,
        ),
        expect.stringMatching(/^professional\/research\/bluetooth-occupancy-2016\/01\/480-/),
      ]),
    );
  });
});
