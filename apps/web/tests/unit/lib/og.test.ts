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
import { checkMedia, ogImage, ogKeys } from "../../../src/lib/og";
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
import { withEnv } from "@markurtz/testing/env";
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
/** A real photo with more than one size as wide as a preview, and where its preview is cropped from. */
const real = content.media.images.find(
  (i) => !i.placeholder && i.widths.filter((w) => w >= 1200).length > 1,
) as (typeof content.media.images)[number];
const REAL_URL = `${MEDIA_BASE}${real.key}/1600-${real.version ?? ""}.webp`;

/** A plain red picture. */
const RED = await sharp({ create: { width: 20, height: 10, channels: 3, background: "#ff0000" } })
  .png()
  .toBuffer();

/** The files a deploy build's preview of a key asks a media host for. */
const askedFor = async (
  key: string,
  og: Pick<typeof import("../../../src/lib/og"), "ogImage"> = { ogImage },
): Promise<string[]> => {
  const urls: string[] = [];
  await og.ogImage(key, {
    strict: true,
    fetcher: async (input) => {
      urls.push(String(input));
      return new Response(new Uint8Array(RED));
    },
  });
  return urls;
};

/** Every file the check asks the site's media host for. */
const checked = async (
  og: Pick<typeof import("../../../src/lib/og"), "checkMedia"> = { checkMedia },
): Promise<string[]> => {
  const urls: string[] = [];
  await og.checkMedia({
    strict: true,
    fetcher: async (input) => {
      urls.push(String(input));
      return new Response(null, { status: 200 });
    },
  });
  expect(urls.filter((url) => !url.startsWith(MEDIA_BASE))).toEqual([]);
  return urls.map((url) => url.slice(MEDIA_BASE.length));
};

/** A picture as small raw pixels, cropped as a preview is. */
const pixels = (picture: Buffer | string): Promise<Buffer> =>
  sharp(picture)
    .resize(60, 32, { fit: "cover" })
    .removeAlpha()
    .toColorspace("srgb")
    .raw()
    .toBuffer();

/** How far a preview is from a drawing, as the mean difference of a color channel. */
const apart = async (preview: Buffer, drawing: string): Promise<number> => {
  const [a, b] = await Promise.all([pixels(preview), pixels(drawing)]);
  expect(a.length).toBe(b.length);
  return a.reduce((sum, v, i) => sum + Math.abs(v - (b[i] as number)), 0) / a.length;
};

describe("a missing media file", { tags: ["sanity"] }, () => {
  test("a test build is not the deploy build", () => {
    expect(DEPLOY_BUILD).toBe(false);
  });

  test("the deploy build fails on a missing file, or on no answer", async () => {
    await expect(ogImage(real.key, { strict: true, fetcher: answer(404) })).rejects.toThrow(
      `${REAL_URL} is missing from the media host (404) (this build needs every real file`,
    );
    await expect(ogImage(real.key, { strict: true, fetcher: offline })).rejects.toThrow(
      /no answer/,
    );
  });

  test("any other build shows the placeholder and never calls the media host", async () => {
    const fetcher = vi.fn<typeof fetch>(answer(200));
    const warn = vi.fn<(message: string) => void>();
    const shown = await ogImage(real.key, { strict: false, fetcher, warn });
    expect(await apart(shown, placeholderFile(real.key))).toBeLessThan(3);
    expect(fetcher).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  test("the deploy build stops at a media host that is not a web address, without asking it", async () => {
    withEnv({ PUBLIC_MEDIA_BASE: "file:///media/" });
    vi.resetModules();
    const og = await import("../../../src/lib/og");
    const fetcher = vi.fn<typeof fetch>(answer(200));
    await expect(og.ogImage(real.key, { strict: true, fetcher })).rejects.toThrow(
      /PUBLIC_MEDIA_BASE/,
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  test("a file that is there is used", async () => {
    const host: typeof fetch = async () => new Response(new Uint8Array(RED));
    const [r, g, b] = await pixels(await ogImage(real.key, { strict: true, fetcher: host }));
    expect(r).toBeGreaterThan(240);
    expect([g, b].every((v) => (v as number) < 16)).toBe(true);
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

  test("an HDR photo's HDR copies are checked beside its WebPs", async () => {
    withMedia({
      images: [buildImage({ key: "studio/hdr-album/01", widths: [480, 960], hdr: true })],
    });
    expect((await checked()).filter((f) => f.startsWith("studio/hdr-album/01/"))).toEqual([
      "studio/hdr-album/01/480-0123abcd.webp",
      "studio/hdr-album/01/480-0123abcd-hdr.jpg",
      "studio/hdr-album/01/960-0123abcd.webp",
      "studio/hdr-album/01/960-0123abcd-hdr.jpg",
    ]);
  });

  test("placeholders are never checked", async () => {
    expect(
      (await checked()).filter((f) => /^(site\/coming-soon|studio\/antarctica\/02)\//.test(f)),
    ).toEqual([]);
  });
});

describe("preview sources", { tags: ["sanity"] }, () => {
  const placeholderPhoto = content.media.images.find((i) => i.placeholder)?.key ?? "";

  test("every page's preview key is listed once, sorted", () => {
    const keys = ogKeys();
    expect(keys).toEqual([...new Set(keys)].toSorted());
    expect(keys.length).toBeGreaterThan(0);
  });

  test("a placeholder photo comes from its drawing's file", async () => {
    expect(await askedFor(placeholderPhoto)).toEqual([]);
    const preview = await ogImage(placeholderPhoto);
    expect(await apart(preview, placeholderFile(placeholderPhoto))).toBeLessThan(3);
  });

  test("a placeholder film's poster comes from the film drawing", async () => {
    withMedia({ films: [buildFilm({ key: "studio/albums/an-album/film", placeholder: true })] });
    const poster = "studio/albums/an-album/film-poster";
    expect(await askedFor(poster)).toEqual([]);
    const preview = await ogImage(poster);
    const film = "src/assets/placeholders/film.svg";
    expect(await apart(preview, film)).toBeLessThan(3);
    // Not just any drawing: the album's is further from it.
    expect(await apart(preview, placeholderFile("site/coming-soon"))).toBeGreaterThan(
      await apart(preview, film),
    );
  });

  test("a real photo's preview is cropped from its smallest size as wide as the preview", async () => {
    expect(real.widths.filter((w) => w >= 1200).toSorted((x, y) => x - y)[0]).toBe(1600);
    expect(await askedFor(real.key)).toEqual([REAL_URL]);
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
    expect(await askedFor("studio/albums/small/01", og)).toEqual([
      `${MEDIA_BASE}studio/albums/small/01/960-0123abcd.webp`,
    ]);
  });

  test("every preview made from one drawing is encoded once and shared", async () => {
    const og = await withRecords({}, () => import("../../../src/lib/og"));
    const album = await og.ogImage("site/coming-soon", { strict: false });
    expect(await og.ogImage(real.key, { strict: false })).toBe(album);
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

  test("a real film's preview is its poster on the media host", async () => {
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
    expect(await askedFor("studio/x/film-poster")).toEqual([
      `${MEDIA_BASE}studio/x/film/poster-0123abcd.jpg`,
    ]);
  });

  test("a poster key with no film stops, naming it", async () => {
    await expect(ogImage("studio/nowhere/film-poster")).rejects.toThrow(
      "No film for the preview studio/nowhere/film-poster in any media record",
    );
  });

  test("the deploy build crops a real photo's preview from the media host's file", async () => {
    const host: typeof fetch = async () => new Response(new Uint8Array(RED));
    const jpeg = await ogImage(real.key, { strict: true, fetcher: host });
    expect((await sharp(jpeg).metadata()).width).toBe(1200);
  });

  test("a preview is a 1200×630 sRGB JPEG", async () => {
    const jpeg = await ogImage(placeholderPhoto, { strict: false });
    const meta = await sharp(jpeg).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 1200, 630]);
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
      http.get(REAL_URL, () => HttpResponse.arrayBuffer(new Uint8Array(RED).buffer)),
      http.head("https://m.example.test/a.webp", () => new HttpResponse(null, { status: 200 })),
    );
    const [r, g] = await pixels(await ogImage(real.key, { strict: true }));
    expect([(r as number) > 240, (g as number) < 16]).toEqual([true, true]);
    expect(await checkMedia({ strict: true }, ["a.webp"], "https://m.example.test/")).toEqual([]);
  });

  test("a real film's copies and poster, and each PDF and its cover, are on the list to check", async () => {
    const og = await withRecords({}, () => import("../../../src/lib/og"));
    expect(await checked(og)).toEqual(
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
