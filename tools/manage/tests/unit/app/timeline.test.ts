// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Location history for Settings: the Mac's file picker, and what each named file holds.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { Jobs } from "../../../src/app/jobs.ts";
import { appOf, type AppContext, KEY_COOKIE } from "../../../src/app/server.ts";
import { FIXTURES, scratch } from "../../helpers/media.ts";
import { fakeProgram } from "../../helpers/program.ts";
import { EMPTY, saveLocal } from "../../helpers/settings.ts";

const KEY = "launch-key";
const PORT = 5199;

/** An app over settings naming these Timeline files. */
const appWith = (timeline: string[], more: Partial<AppContext> = {}) => {
  const local = join(scratch(), "settings.yaml");
  saveLocal({ ...EMPTY, timeline }, local);
  const ctx = {
    key: KEY,
    port: PORT,
    mode: { dev: false },
    localFile: local,
    jobs: new Jobs(),
    // The places routes hang their lookups on the scanner's places; these tests use none.
    scanner: { places: {} } as unknown as AppContext["scanner"],
    ...more,
  };
  const ask = async (path: string, method = "GET") =>
    (
      await appOf(ctx).request(path, {
        method,
        headers: { host: `127.0.0.1:${PORT}`, cookie: `${KEY_COOKIE}=${KEY}` },
      })
    ).json() as Promise<Record<string, unknown>>;
  return { ctx, ask };
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("location history", { tags: ["smoke"] }, () => {
  test("says what each file covers, or why it can't be read, reading it once as a job", async () => {
    const bad = join(scratch(), "notes.json");
    writeFileSync(bad, "not json");
    const gpx = join(FIXTURES, "track.gpx");
    const empty = join(scratch(), "empty.gpx");
    writeFileSync(
      empty,
      '<?xml version="1.0"?><gpx version="1.1"><trk><trkseg></trkseg></trk></gpx>',
    );
    const { ctx, ask } = appWith([gpx, bad, "/gone/Timeline.json", empty], { platform: "linux" });
    const got = await ask("/api/timeline");
    expect(got["picker"]).toBe(false);
    const [first, second, third] = got["files"] as Record<string, unknown>[];
    expect(first).toMatchObject({
      path: gpx,
      name: "track.gpx",
      from: Date.parse("2024-12-24T13:00:00Z"),
    });
    expect(first?.["points"]).toBeGreaterThan(1);
    expect(first?.["to"]).toBeGreaterThan(first?.["from"] as number);
    expect(second).toEqual({
      path: bad,
      name: "notes.json",
      problem: "it is neither GPX nor a Google Maps Timeline export",
    });
    expect(third).toMatchObject({ name: "Timeline.json" });
    expect(third?.["problem"]).toBe("can't read the file: is its drive connected?");
    // A file with no timed point says so, with no first or last time made up.
    const fourth = (got["files"] as Record<string, unknown>[])[3];
    expect(fourth?.["problem"]).toEqual(expect.any(String));
    expect(fourth).not.toHaveProperty("from");
    const reads = ctx.jobs.list().filter((j) => j.title === "Loading location history");
    expect(reads).toHaveLength(4);
    // Asked again, the file read is answered from the cache; only the two that failed are tried.
    await ask("/api/timeline");
    expect(ctx.jobs.list().filter((j) => j.title === "Loading location history")).toHaveLength(7);
  });

  test("reads a file asked for twice at once as one job", async () => {
    const { ctx, ask } = appWith([join(FIXTURES, "track.gpx")], { platform: "linux" });
    const [one, two] = await Promise.all([ask("/api/timeline"), ask("/api/timeline")]);
    expect(two).toEqual(one);
    expect(ctx.jobs.list().filter((j) => j.title === "Loading location history")).toHaveLength(1);
  });

  test("offers the picker on a Mac, and gives back the file chosen or none", async () => {
    const chosen: (string | undefined)[] = ["/Users/me/Timeline.json", undefined];
    const { ask } = appWith([], { platform: "darwin", pickFile: async () => chosen.shift() });
    expect((await ask("/api/timeline"))["picker"]).toBe(true);
    expect(await ask("/api/timeline/pick", "POST")).toEqual({ path: "/Users/me/Timeline.json" });
    expect(await ask("/api/timeline/pick", "POST")).toEqual({});
    const off = appWith([], { platform: "linux" });
    expect(await off.ask("/api/timeline/pick", "POST")).toEqual({});
  });

  test("asks macOS for one file, and takes a cancel or another system as none", async () => {
    const asked = fakeProgram("osascript", "echo /Users/me/Timeline.json");
    const { ask } = appWith([], { platform: "darwin" });
    expect(await ask("/api/timeline/pick", "POST")).toEqual({ path: "/Users/me/Timeline.json" });
    expect(asked()).toEqual([expect.stringMatching(/^-e POSIX path of \(choose file /)]);
    fakeProgram("osascript", "exit 1");
    expect(await ask("/api/timeline/pick", "POST")).toEqual({});
    fakeProgram("osascript", "echo");
    expect(await ask("/api/timeline/pick", "POST")).toEqual({});
  });
});
