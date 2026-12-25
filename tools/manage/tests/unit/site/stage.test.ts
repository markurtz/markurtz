// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Publish's upload: the staged copies the records name go to the host and leave the staging
// folder; the rest are dropped only once every send worked; a failed copy stops the run and leaves
// what's left staged. One file staged on its place says its number, what it lacks, or why it can't go.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import type { MediaRecord } from "@markurtz/media-contract/records";
import { localStorage, type Storage } from "../../../src/storage.ts";
import { stagedIn, stagedNumbers, stageFile, uploadStaged } from "../../../src/site/stage.ts";
import { planSync, sendSync } from "../../../src/sync/send.ts";
import { readTicked, tickedStamp } from "../../../src/sync/ticked.ts";

// The Sync itself is tested with it; here only what stageFile makes of its plan.
vi.mock(import("../../../src/sync/send.ts"), async (real) => ({
  ...(await real()),
  planSync: vi.fn<typeof planSync>(),
  sendSync: vi.fn<typeof sendSync>(),
}));

/** A staging folder holding these keys, each with its own name as its bytes. */
const staging = (keys: readonly string[]): string => {
  const dir = mkdtempSync(join(tmpdir(), "manage-staged-"));
  for (const k of keys) {
    mkdirSync(dirname(join(dir, k)), { recursive: true });
    writeFileSync(join(dir, k), k);
  }
  return dir;
};

/** A record of one picture at 480 and 960 wide, version v. */
const record = (path: string, version = "0a1b2c3d"): { path: string; record: MediaRecord } => ({
  path,
  record: {
    kind: "album",
    next: 2,
    files: [
      {
        n: 1,
        kind: "image",
        name: "a.jpg",
        fingerprint: "f".repeat(64),
        version,
        width: 960,
        height: 640,
        widths: [480, 960],
      },
    ],
    runs: [],
  } as unknown as MediaRecord,
});

const KEPT = ["studio/albums/a/01/480-0a1b2c3d.webp", "studio/albums/a/01/960-0a1b2c3d.webp"];
const STRAY = "studio/albums/gone/01/480-99999999.webp";

describe("uploading what's staged", { tags: ["smoke"] }, () => {
  test("sends what the records name, drops the rest, and empties the folder", async () => {
    const dir = staging([...KEPT, STRAY]);
    const hostDir = mkdtempSync(join(tmpdir(), "manage-host-"));
    const host = localStorage(hostDir);
    const told: string[] = [];
    const done = await uploadStaged(dir, host, [record("studio/albums/a")], {
      progress: (_n, _of, label) => told.push(label),
    });
    expect(done).toEqual({ sent: KEPT, dropped: [STRAY], lost: ["studio/albums/gone"] });
    expect(told.toSorted()).toEqual(KEPT);
    for (const k of KEPT) expect(readFileSync(join(hostDir, k), "utf8")).toBe(k);
    expect(existsSync(join(hostDir, STRAY))).toBe(false);
    expect(await stagedIn(dir)).toEqual([]);
  });

  test("a dry run lists what it would send and changes nothing", async () => {
    const dir = staging([...KEPT, STRAY]);
    const host = localStorage(mkdtempSync(join(tmpdir(), "manage-host-")));
    const done = await uploadStaged(dir, host, [record("studio/albums/a")], { dryRun: true });
    expect(done).toEqual({ sent: KEPT, dropped: [STRAY], lost: ["studio/albums/gone"] });
    expect(await stagedIn(dir)).toEqual([...KEPT, STRAY].toSorted());
    expect(await host.list()).toEqual([]);
  });

  test("a copy that fails stops the run; what wasn't sent stays staged, and nothing is dropped", async () => {
    const dir = staging([...KEPT, STRAY]);
    const hostDir = mkdtempSync(join(tmpdir(), "manage-host-"));
    const real = localStorage(hostDir);
    const host: Storage = {
      ...real,
      put: async (key, body, type) => {
        if (key.includes("960")) throw new Error("R2 put failed: 503");
        await real.put(key, body, type);
      },
    };
    await expect(uploadStaged(dir, host, [record("studio/albums/a")])).rejects.toThrow(/503/);
    expect(await stagedIn(dir)).toEqual([KEPT[1], STRAY].toSorted());
    expect(await real.list()).toEqual([KEPT[0]]);
  });

  test("nothing staged sends nothing; a stopped run sends nothing more", async () => {
    const empty = staging([]);
    const host = localStorage(mkdtempSync(join(tmpdir(), "manage-host-")));
    expect(await uploadStaged(empty, host, [])).toEqual({ sent: [], dropped: [], lost: [] });
    const dir = staging(KEPT);
    const stop = new AbortController();
    stop.abort();
    await expect(
      uploadStaged(dir, host, [record("studio/albums/a")], { signal: stop.signal }),
    ).rejects.toThrow(/abort/i);
    expect(await stagedIn(dir)).toEqual(KEPT);
  });

  test("a page's pictures whose copies wait are named by their numbers, once each", async () => {
    const dir = staging([
      "studio/albums/a/02/480-0a1b2c3d.webp",
      "studio/albums/a/02/960-0a1b2c3d.webp",
      "studio/albums/a/01/480-0a1b2c3d.webp",
      "studio/albums/ab/07/480-0a1b2c3d.webp",
    ]);
    expect(await stagedNumbers(dir, "studio/albums/a")).toEqual([1, 2]);
    expect(await stagedNumbers(dir, "studio/albums/none")).toEqual([]);
  });
});

/** A plan of one item, as planSync gives it, with these steps, gaps and reasons. */
const planned = (item: object): Awaited<ReturnType<typeof planSync>> =>
  ({ items: [item] }) as unknown as Awaited<ReturnType<typeof planSync>>;

describe("staging one file on its place", { tags: ["smoke"] }, () => {
  test("says its number and what it lacks, and sends it", async () => {
    vi.mocked(planSync).mockResolvedValueOnce(
      planned({
        kind: "item",
        steps: [{ name: "hall.jpg", n: 3 }],
        kept: [],
        held: [],
        gaps: { "hall.jpg": ["alt text"] },
      }),
    );
    expect(await stageFile("professional/speaking/a", "/x/hall.jpg")).toEqual({
      n: 3,
      gaps: ["alt text"],
    });
    expect(planSync).toHaveBeenLastCalledWith(
      ["/x/hall.jpg"],
      { to: "professional/speaking/a", allowGaps: true, added: true },
      {},
    );
    // Dropped on its place, it was picked by hand: it is ticked there.
    expect(readTicked("professional/speaking/a").ticked).toEqual([{ name: "hall.jpg" }]);
    expect(sendSync).toHaveBeenCalledTimes(1);
    vi.mocked(planSync).mockResolvedValueOnce(
      planned({ kind: "item", steps: [{ name: "b.jpg", n: 4 }], kept: [], held: [], gaps: {} }),
    );
    expect(await stageFile("professional/speaking/a", "/x/b.jpg")).toEqual({ n: 4, gaps: [] });
  });

  test("names why it can't go, and sends nothing", async () => {
    vi.mocked(sendSync).mockClear();
    vi.mocked(planSync).mockResolvedValueOnce(
      planned({
        kind: "item",
        blocked: "release",
        steps: [{ name: "p.jpg", n: 1 }],
        kept: ["kept out by select.yaml"],
        held: [{ why: ["no model release"] }],
        gaps: {},
      }),
    );
    await expect(stageFile("studio/albums/a", "/x/p.jpg")).rejects.toThrow(
      "p.jpg can't go on studio/albums/a: kept out by select.yaml; no model release",
    );
    vi.mocked(planSync).mockResolvedValueOnce(planned({ kind: "new" }));
    await expect(stageFile("studio/albums/a", "/x/p.jpg")).rejects.toThrow(
      /^p\.jpg can't go on studio\/albums\/a$/,
    );
    expect(sendSync).not.toHaveBeenCalled();
  });

  test("a file that can't go isn't left ticked, and the ticks there before stay", async () => {
    const refuse = (): void => {
      vi.mocked(planSync).mockResolvedValueOnce(planned({ kind: "new" }));
    };
    // A page with no list yet gets none from a refused drop.
    refuse();
    await expect(stageFile("studio/albums/b", "/x/notes.txt")).rejects.toThrow(/can't go/);
    expect(tickedStamp("studio/albums/b")).toBe("");
    // One with a list keeps it as it was, whether the plan refuses the file or fails.
    vi.mocked(planSync).mockResolvedValueOnce(
      planned({ kind: "item", steps: [{ name: "a.jpg", n: 1 }], kept: [], held: [], gaps: {} }),
    );
    await stageFile("studio/albums/b", "/x/a.jpg");
    refuse();
    await expect(stageFile("studio/albums/b", "/x/notes.txt")).rejects.toThrow(/can't go/);
    vi.mocked(planSync).mockRejectedValueOnce(new Error("the folder can't be read"));
    await expect(stageFile("studio/albums/b", "/x/c.jpg")).rejects.toThrow("can't be read");
    // A file ticked before its drop was refused stays ticked.
    refuse();
    await expect(stageFile("studio/albums/b", "/y/a.jpg")).rejects.toThrow(/can't go/);
    expect(readTicked("studio/albums/b").ticked).toEqual([{ name: "a.jpg" }]);
  });
});
