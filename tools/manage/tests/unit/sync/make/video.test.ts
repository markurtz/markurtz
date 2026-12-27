// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Films, PDFs and downloads: how a film is probed and sized, how a PDF's cover is drawn, what a
// download's type is, and which of a folder's files stay.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { noFacts } from "../../../../src/meta/facts.ts";
import { Gazetteer } from "../../../../src/meta/places.ts";
import { ExifTool } from "../../../../src/shared/exiftool.ts";
import { cleanFilm } from "../../../../src/sync/make/clean.ts";
import { isJunk, typeOf } from "../../../../src/sync/make/file.ts";
import { writeCopies } from "../../../../src/sync/make/image.ts";
import { drawCover, makeCover } from "../../../../src/sync/make/pdf.ts";
import { filmArgs, makeFilm, probe, type Probe } from "../../../../src/sync/make/video.ts";
import { readFolder } from "../../../../src/sync/read.ts";
import { fakeProgram } from "../../../helpers/program.ts";
import { fakePdftoppm, pdf, photo, scratch, tagsOf, video } from "../../../helpers/media.ts";

/** What is said of a film when ffprobe answers with this stream and length. */
const probed = async (stream?: Record<string, unknown>, duration?: string): Promise<Probe> => {
  const answer = {
    streams: stream ? [stream] : [],
    ...(duration ? { format: { duration } } : {}),
  };
  fakeProgram("ffprobe", `echo '${JSON.stringify(answer)}'`);
  return probe("/f/film.mp4");
};

/** What a pattern's group finds in a run's arguments. */
const pick = (of: RegExp, run: string | undefined) => of.exec(run ?? "")?.[1];

/** What is made of a film this size and length, and how ffmpeg, a stand-in, was asked for each. */
const made = async (width: number, height: number, seconds = 1) => {
  const d = scratch();
  const still = await photo(d, "still.jpg");
  const asked = fakeProgram("ffmpeg", `for out; do :; done\ncp '${still}' "$out"`);
  const film = await makeFilm("/f/film.mp4", { width, height, seconds, hdr: false }, d);
  const runs = asked();
  return {
    copies: film.copies.map((c, i) => [c.copy, pick(/scale=(\d+:\d+)/, runs[i])]),
    size: { width: film.width, height: film.height },
    duration: film.duration,
    posterAt: pick(/-ss (\S+)/, runs.at(-1)),
  };
};

/** Reads files with a real exiftool and a stand-in ffprobe. */
const read = async (files: string[], probeFilm: (file: string) => Promise<Probe>) => {
  const tool = new ExifTool("exiftool");
  try {
    return await readFolder({ tool, places: new Gazetteer(tool), probe: probeFilm }, files);
  } finally {
    await tool.close();
  }
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("films", { tags: ["sanity"] }, () => {
  test("ffprobe's answer: the size as it plays, the length and the range", async () => {
    expect(await probed({ width: 1920, height: 1080 }, "12.5")).toEqual({
      width: 1920,
      height: 1080,
      seconds: 12.5,
      hdr: false,
    });
    // A phone's portrait film is stored on its side.
    expect(
      await probed({
        width: 3840,
        height: 2160,
        color_transfer: "arib-std-b67",
        side_data_list: [{}, { rotation: -90 }],
      }),
    ).toEqual({ width: 2160, height: 3840, seconds: 0, hdr: true });
    expect(
      await probed({ width: 640, height: 360, side_data_list: [{ rotation: 180 }] }),
    ).toMatchObject({ width: 640, height: 360 });
    await expect(probed()).rejects.toThrow(/no picture/);
    // A film whose container states no length, or a broken one, has a length of zero.
    expect((await probed({ width: 640, height: 360 }, "N/A")).seconds).toBe(0);
    expect((await probed({ width: 640, height: 360 }, "-3")).seconds).toBe(0);
  });

  test.each([
    [640, 360, [[1080, "640:360"]]],
    [
      3840,
      2160,
      [
        [1080, "1920:1080"],
        [2160, "3840:2160"],
      ],
    ],
    [
      2160,
      3840,
      [
        [1080, "1080:1920"],
        [2160, "2160:3840"],
      ],
    ],
    // Never larger than the film, but for the even sides H.264 wants.
    [641, 361, [[1080, "642:362"]]],
    [1, 1, [[1080, "2:2"]]],
  ])("a film of %i by %i: 1080p always, 4K when it is that big", async (width, height, copies) => {
    const film = await made(width, height);
    expect(film.copies).toEqual(copies);
    // The page reserves the 1080p copy's size.
    expect(`${film.size.width}:${film.size.height}`).toBe(copies[0]?.[1]);
  });

  test.each([
    [0.2, "0:01", "0.1"],
    [0.5, "0:01", "0.25"],
    [59.6, "1:00", "1"],
    [134, "2:14", "1"],
    [Number.NaN, "0:01", "0"],
    [-4, "0:01", "0"],
  ])("a film of %d seconds is %s long, its poster taken at %s", async (seconds, duration, at) => {
    expect(await made(64, 36, seconds)).toMatchObject({ duration, posterAt: at });
  });

  test("ffprobe reads a real film", { timeout: 30_000 }, async () => {
    const d = scratch();
    expect(
      await probe(video(d, "a.mp4", {}, { width: 96, height: 54, seconds: 0.5 })),
    ).toMatchObject({ width: 96, height: 54, hdr: false });
  });

  test("a film's copies say its camera, time and zone, and what a picture's say", () => {
    expect(filmArgs(undefined, noFacts())).toEqual([]);
    expect(
      filmArgs(
        { make: "Apple", model: "iPhone 16 Pro", lens: "iPhone 16 Pro back camera" },
        { ...noFacts(), taken: "2024-12-28 09:25:01.50", zone: "-03:00", town: "Ushuaia" },
        { tags: { scene: ["Landing"] } },
      ),
    ).toEqual([
      "-XMP-tiff:Make=Apple",
      "-XMP-tiff:Model=iPhone 16 Pro",
      "-XMP-exifEX:LensModel=iPhone 16 Pro back camera",
      "-XMP-exif:DateTimeOriginal=2024:12:28 09:25:01.50-03:00",
      "-XMP-photoshop:City=Ushuaia",
      "-XMP-lr:HierarchicalSubject=Scene|Landing",
      "-XMP-dc:Subject=Landing",
    ]);
    expect(filmArgs({}, { ...noFacts(), taken: "2024-12-28 09:25:01" })).toEqual([
      "-XMP-exif:DateTimeOriginal=2024:12:28 09:25:01",
    ]);
  });

  test(
    "a real film's copies keep what is written, and still start playing first",
    {
      timeout: 60_000,
    },
    async () => {
      const d = scratch();
      const film = video(d, "a.mp4", { "Keys:GPSCoordinates": "54.8 -68.3" });
      const sent = await makeFilm(film, await probe(film), d);
      const tool = new ExifTool("exiftool");
      try {
        await writeCopies(
          tool,
          film,
          filmArgs(
            { model: "iPhone 16 Pro" },
            { ...noFacts(), town: "Ushuaia" },
            {
              tags: { who: ["Ana"] },
            },
          ),
          sent.copies.map((c) => c.file),
        );
      } finally {
        await tool.close();
      }
      const copy = (sent.copies[0] as { file: string }).file;
      const tags = tagsOf(copy, "-a");
      expect(tags).toMatchObject({
        "XMP-tiff:Model": "iPhone 16 Pro",
        "XMP-photoshop:City": "Ushuaia",
        "XMP-lr:HierarchicalSubject": "Who|Ana",
        "XMP-iptcExt:PersonInImage": "Ana",
      });
      expect(Object.keys(tags).join(" ")).not.toMatch(/GPS/);
      // faststart: the index (moov) still comes before the frames (mdat).
      const bytes = readFileSync(copy).toString("latin1");
      expect(bytes.indexOf("moov")).toBeLessThan(bytes.indexOf("mdat"));
    },
  );
});

describe("stopping", { tags: ["sanity"] }, () => {
  test("a film's encode, its clean copy and a PDF's cover are cut off when the run is stopped", async () => {
    const d = scratch();
    const film = video(d, "a.mp4");
    const stop = new AbortController();
    stop.abort();
    await expect(makeFilm(film, await probe(film), d, stop.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
    const tool = new ExifTool("exiftool");
    try {
      await expect(
        cleanFilm(
          tool,
          { file: film, kind: "video", facts: noFacts(), info: undefined },
          join(d, "out.mp4"),
          stop.signal,
        ),
      ).rejects.toMatchObject({ name: "AbortError" });
    } finally {
      await tool.close();
    }
    // Stopped, not "could not draw": the tool is there.
    vi.stubEnv("MANAGE_PDFTOPPM", await fakePdftoppm());
    await expect(drawCover(pdf(d, "a.pdf"), d, "linux", stop.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});

describe("PDF covers and downloads", { tags: ["sanity"] }, () => {
  test("the first page is drawn by pdftoppm off the Mac, and copied like a picture", async () => {
    vi.stubEnv("MANAGE_PDFTOPPM", await fakePdftoppm());
    const d = scratch();
    const file = pdf(d, "a.pdf");
    expect(await drawCover(file, d, "darwin")).toBe(join(d, "cover.png"));
    expect(await makeCover(file, d)).toMatchObject({ width: 300, height: 400 });
    vi.stubEnv("MANAGE_PDFTOPPM", join(d, "nothing-here"));
    await expect(drawCover(file, d, "linux")).rejects.toThrow(
      /could not draw .*a\.pdf's first page/,
    );
  });

  test("a download's type by its extension, and the system's own files left out", () => {
    expect(typeOf("/x/leg.3MF")).toBe("model/3mf");
    expect(typeOf("/x/part.stp")).toBe("model/step");
    expect(typeOf("/x/cuts.csv")).toBe("text/csv");
    expect(typeOf("/x/model.f3d")).toBe("application/octet-stream");
    expect(isJunk("Thumbs.db")).toBe(true);
    expect(isJunk("desktop.ini")).toBe(true);
    expect(isJunk("notes.txt")).toBe(false);
  });
});

describe("a folder's files", { tags: ["sanity"], timeout: 30_000 }, () => {
  test("an HDR film, or one ffprobe can't read, stays", async () => {
    const d = scratch();
    const film = video(d, "hdr.mov");
    const hdr = await read([film], async () => ({ width: 64, height: 36, seconds: 1, hdr: true }));
    expect(hdr.uploads).toEqual([]);
    expect(hdr.kept[0]).toContain("hdr.mov: an HDR film's copies would look washed out");
    const bad = await read([film], async () => {
      throw new Error("moov atom not found\nmore");
    });
    expect(bad.kept[0]).toContain("hdr.mov: ffprobe could not read it (moov atom not found)");
  });

  test("a file exiftool can't read at all stays", async () => {
    const d = join(scratch(), "x");
    mkdirSync(d);
    writeFileSync(join(d, "a.jpg"), "");
    const tool = {
      json: async () => [],
      unread: (_: unknown, files: string[]) => files,
    } as unknown as ExifTool;
    const got = await readFolder({ tool, places: new Gazetteer(tool) }, [join(d, "a.jpg")]);
    expect(got.kept).toEqual([expect.stringContaining("a.jpg: exiftool could not read it")]);
  });

  test("a second export of one name stays, and says which file goes up", async () => {
    const d = scratch();
    const jpg = await photo(d, "a.jpg");
    const png = await photo(d, "a.png");
    const got = await read([jpg, png], () => Promise.reject(new Error("no film")));
    expect(got.uploads.map((u) => u.name)).toEqual(["a.jpg"]);
    expect(got.kept).toEqual([`${png}: it is one picture with a.jpg, which goes up, so it stays`]);
  });

  test("a 360 camera's own film stays, as needing an export, and is never a download", async () => {
    const d = scratch();
    writeFileSync(join(d, "VID_1.insv"), "360 film");
    const tool = {
      json: async () => [],
      unread: (_: unknown, files: string[]) => files,
    } as unknown as ExifTool;
    const got = await readFolder({ tool, places: new Gazetteer(tool) }, [join(d, "VID_1.insv")]);
    expect(got.kept).toEqual([
      `${join(d, "VID_1.insv")}: needs an export (360 camera file), so it stays`,
    ]);
    expect(got.uploads).toEqual([]);
  });

  test("a 360 camera's own film beside its export goes with it, and nothing stays", async () => {
    const d = scratch();
    const film = video(d, "VID_2.mp4");
    writeFileSync(join(d, "VID_2.insv"), "360 film");
    const got = await read([film, join(d, "VID_2.insv")], async () => ({
      width: 64,
      height: 36,
      seconds: 1,
      hdr: false,
    }));
    expect(got.kept).toEqual([]);
    expect(got.uploads).toHaveLength(1);
  });
});
