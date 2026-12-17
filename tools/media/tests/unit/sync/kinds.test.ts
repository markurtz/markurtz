// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Films, PDFs and downloads: how a film is probed and sized, how a PDF's cover is drawn, what a
// download's type is, and which of a folder's files stay.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { Gazetteer } from "../../../src/meta/places.ts";
import { ExifTool } from "../../../src/shared/exiftool.ts";
import { isJunk, typeOf } from "../../../src/sync/make/file.ts";
import { drawCover, makeCover } from "../../../src/sync/make/pdf.ts";
import {
  copiesFor,
  durationText,
  probe,
  probeOf,
  type Probe,
  sizeFor,
} from "../../../src/sync/make/video.ts";
import { readFolder } from "../../../src/sync/read.ts";
import { fakePdftoppm, pdf, scratch, video } from "../../helpers/media.ts";

/** ffprobe's JSON for one stream. */
const answer = (stream: Record<string, unknown>, duration?: string) =>
  JSON.stringify({ streams: [stream], ...(duration ? { format: { duration } } : {}) });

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
  test("ffprobe's answer: the size as it plays, the length and the range", () => {
    expect(probeOf(answer({ width: 1920, height: 1080 }, "12.5"))).toEqual({
      width: 1920,
      height: 1080,
      seconds: 12.5,
      hdr: false,
    });
    // A phone's portrait film is stored on its side.
    expect(
      probeOf(
        answer({
          width: 3840,
          height: 2160,
          color_transfer: "arib-std-b67",
          side_data_list: [{}, { rotation: -90 }],
        }),
      ),
    ).toEqual({ width: 2160, height: 3840, seconds: 0, hdr: true });
    expect(
      probeOf(answer({ width: 640, height: 360, side_data_list: [{ rotation: 180 }] })),
    ).toMatchObject({ width: 640, height: 360 });
    expect(() => probeOf(JSON.stringify({ streams: [] }))).toThrow(/no picture/);
  });

  test("1080p always, 4K when the film is that big, never larger than the film", () => {
    expect(copiesFor({ width: 640, height: 360 })).toEqual([1080]);
    expect(copiesFor({ width: 3840, height: 2160 })).toEqual([1080, 2160]);
    expect(copiesFor({ width: 2160, height: 3840 })).toEqual([1080, 2160]);
    expect(sizeFor({ width: 3840, height: 2160 }, 1080)).toEqual({ width: 1920, height: 1080 });
    expect(sizeFor({ width: 2160, height: 3840 }, 1080)).toEqual({ width: 1080, height: 1920 });
    expect(sizeFor({ width: 641, height: 361 }, 1080)).toEqual({ width: 642, height: 362 });
    expect(sizeFor({ width: 1, height: 1 }, 1080)).toEqual({ width: 2, height: 2 });
  });

  test("a length as m:ss, at least a second", () => {
    expect(durationText(0.2)).toBe("0:01");
    expect(durationText(59.6)).toBe("1:00");
    expect(durationText(134)).toBe("2:14");
  });

  test("ffprobe reads a real film", { timeout: 30_000 }, async () => {
    const d = scratch();
    expect(
      await probe(video(d, "a.mp4", {}, { width: 96, height: 54, seconds: 0.5 })),
    ).toMatchObject({ width: 96, height: 54, hdr: false });
  });
});

describe("PDF covers and downloads", { tags: ["sanity"] }, () => {
  test("the first page is drawn by pdftoppm off the Mac, and copied like a picture", async () => {
    vi.stubEnv("MEDIA_PDFTOPPM", await fakePdftoppm());
    const d = scratch();
    const file = pdf(d, "a.pdf");
    expect(drawCover(file, d, "darwin")).toBe(join(d, "cover.png"));
    expect(await makeCover(file, d)).toMatchObject({ width: 300, height: 400 });
    vi.stubEnv("MEDIA_PDFTOPPM", join(d, "nothing-here"));
    expect(() => drawCover(file, d, "linux")).toThrow(/could not draw .*a\.pdf's first page/);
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
    const tool = { json: async () => [] } as unknown as ExifTool;
    const got = await readFolder({ tool, places: new Gazetteer(tool) }, [join(d, "a.jpg")]);
    expect(got.kept).toEqual([expect.stringContaining("a.jpg: exiftool could not read it")]);
  });
});
