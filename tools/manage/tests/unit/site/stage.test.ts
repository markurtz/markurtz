// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Publish's upload: the staged copies the records name go to the host and leave the staging
// folder; the rest are dropped; a failed copy stops the run and leaves what's left staged.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";
import type { MediaRecord } from "@markurtz/media-contract/records";
import { localStorage, type Storage } from "../../../src/storage.ts";
import { stagedIn, uploadStaged } from "../../../src/site/stage.ts";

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
    expect(done).toEqual({ sent: KEPT, dropped: [STRAY] });
    expect(told.toSorted()).toEqual(KEPT);
    for (const k of KEPT) expect(readFileSync(join(hostDir, k), "utf8")).toBe(k);
    expect(existsSync(join(hostDir, STRAY))).toBe(false);
    expect(await stagedIn(dir)).toEqual([]);
  });

  test("a dry run lists what it would send and changes nothing", async () => {
    const dir = staging([...KEPT, STRAY]);
    const host = localStorage(mkdtempSync(join(tmpdir(), "manage-host-")));
    const done = await uploadStaged(dir, host, [record("studio/albums/a")], { dryRun: true });
    expect(done).toEqual({ sent: KEPT, dropped: [STRAY] });
    expect(await stagedIn(dir)).toEqual([...KEPT, STRAY].toSorted());
    expect(await host.list()).toEqual([]);
  });

  test("a copy that fails stops the run and stays staged with what wasn't sent", async () => {
    const dir = staging(KEPT);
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
    expect(await stagedIn(dir)).toEqual([KEPT[1]]);
    expect(await real.list()).toEqual([KEPT[0]]);
  });

  test("nothing staged sends nothing; a stopped run sends nothing more", async () => {
    const empty = staging([]);
    const host = localStorage(mkdtempSync(join(tmpdir(), "manage-host-")));
    expect(await uploadStaged(empty, host, [])).toEqual({ sent: [], dropped: [] });
    const dir = staging(KEPT);
    const stop = new AbortController();
    stop.abort();
    await expect(
      uploadStaged(dir, host, [record("studio/albums/a")], { signal: stop.signal }),
    ).rejects.toThrow(/abort/i);
    expect(await stagedIn(dir)).toEqual(KEPT);
  });
});
