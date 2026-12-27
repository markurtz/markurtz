// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The page's part of a Sync: what an album's page names that the Sync takes away, which stops it
// before anything goes.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, test, vi } from "vitest";
import { CachedExifTool, Caches } from "../../../../src/app/cache.ts";
import { planAlbum, type Planned, runAlbum } from "../../../../src/app/sync/plan.ts";
import { readableRecords } from "../../../../src/catalog/records.ts";
import { Gazetteer } from "../../../../src/meta/places.ts";
import { InputError } from "../../../../src/shared/job.ts";
import { probe } from "../../../../src/sync/make/video.ts";
import { scratch } from "../../../helpers/media.ts";
import { EMPTY } from "../../../helpers/settings.ts";
import { imageEntry, putRecord, siteCopy } from "../../../helpers/site.ts";
import { tick, untick } from "../../../helpers/sync.ts";

const ANT = "studio/albums/antarctica";

const caches = new Caches();
const tool = new CachedExifTool(caches);
const scanner = { tool, places: new Gazetteer(tool), probe, gallery: async () => undefined };

/** Three pictures on the site, each of its own pixels. */
const THREE = [1, 2, 3].map((n) => imageEntry(n, { fingerprint: String(n).repeat(64) }));

let site = "";

afterAll(async () => {
  await tool.close();
  caches.close();
});

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MANAGE_SITE", site);
  putRecord(site, ANT, {
    kind: "album",
    next: 4,
    files: THREE,
    runs: [],
  });
  return () => vi.unstubAllEnvs();
});

const page = (): string => readFileSync(join(site, "src/content", ANT, "page.yaml"), "utf8");

/** The page's part of a Sync that takes these numbered files away: unticked, so they leave. */
const pagePart = async (album: string, ...gone: number[]) => {
  const files = gone.map((n) => `IMG_000${n}.jpg`);
  if (files.length) untick(album, files);
  const side = { records: readableRecords().records, gallery: async () => undefined };
  const local = { ...EMPTY, albums: { [album]: [{ path: scratch() }] } };
  const { view } = await planAlbum(scanner, local, album, side);
  expect(view.remove.map((l) => l.entry)).toEqual(gone.map(String));
  if (files.length) tick(album, files);
  return view.page;
};

describe("the page's part of a Sync", { tags: ["smoke"] }, () => {
  test("what the page names that the Sync takes away is said", async () => {
    writeFileSync(
      join(site, "src/content", ANT, "page.yaml"),
      `${page()}  - section:\n    id: two\n    items: [2]\n  - note: Hi.\n    id: hi\n    after: 2\n`,
    );
    expect(await pagePart(ANT)).toBeUndefined();
    expect(await pagePart(ANT, 1)).toBeUndefined();
    expect(await pagePart(ANT, 2)).toEqual({
      file: `src/content/${ANT}/page.yaml`,
      leaving: [
        'block "hi" sits by file 2, which this Sync takes away',
        'section "two" picks file 2, which this Sync takes away',
      ],
    });
  });

  test("a page that can't be read stops a Sync that takes a picture away", async () => {
    writeFileSync(join(site, "src/content", ANT, "page.yaml"), `${page()}  - nonsense: 1\n`);
    expect(await pagePart(ANT)).toBeUndefined();
    const part = await pagePart(ANT, 2);
    expect(part?.file).toBe(`src/content/${ANT}/page.yaml`);
    expect(part?.leaving).toHaveLength(1);
    expect(part?.leaving[0]).toMatch(/^it can't be read, so what it names can't be checked: /);
  });

  test("a run of media that shows a leaving picture is said too", async () => {
    // Runs of media are for pages laid out as written, such as a project's.
    const desk = "lab/projects/coffee-table";
    const file = join(site, "src/content", desk, "page.yaml");
    putRecord(site, desk, {
      kind: "project",
      next: 4,
      files: THREE,
      runs: [],
    });
    writeFileSync(file, `${readFileSync(file, "utf8")}  - media: [1, 3]\n    id: run\n`);
    expect((await pagePart(desk, 3))?.leaving).toEqual([
      'block "run" shows file 3, which this Sync takes away',
    ]);
  });

  test("a Sync says when it begins to change things, after its own checks", async () => {
    const begun: string[] = [];
    const planned = {
      view: { album: ANT, remove: [{ name: "IMG_0001.jpg", outcome: "leaving", entry: "1" }] },
      plan: { items: [], stamps: {} },
      // Its preview listed another file going, so the removal refuses.
      removing: { removed: [3] },
    } as unknown as Planned;
    const job = { begin: () => begun.push("begun") };
    await expect(runAlbum({ ...planned, plan: undefined }, job)).rejects.toThrow(InputError);
    expect(begun).toEqual([]);
    await expect(runAlbum(planned, job)).rejects.toThrow(InputError);
    expect(begun).toEqual(["begun"]);
  });

  test("a page that names a leaving picture stops the Sync before anything goes", async () => {
    const planned = {
      view: { album: ANT, page: { file: "page.yaml", leaving: ["block x"] } },
      plan: { items: [{ kind: "nonsense" }] },
      removing: undefined,
    } as unknown as Planned;
    await expect(runAlbum(planned, {})).rejects.toThrow("page.yaml: block x");
  });
});
