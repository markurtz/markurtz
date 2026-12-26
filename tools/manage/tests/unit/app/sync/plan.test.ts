// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The page's part of a Sync: what an album's page names that the Sync takes away, which stops it
// before anything goes.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { pagePart, type Planned, runAlbum } from "../../../../src/app/sync/plan.ts";
import { InputError } from "../../../../src/shared/job.ts";
import { imageEntry, putRecord, siteCopy } from "../../../helpers/site.ts";

const ANT = "studio/albums/antarctica";

let site = "";

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MANAGE_SITE", site);
  putRecord(site, ANT, {
    kind: "album",
    next: 4,
    files: [1, 2, 3].map((n) => imageEntry(n)),
    runs: [],
  });
  return () => vi.unstubAllEnvs();
});

const page = (): string => readFileSync(join(site, "src/content", ANT, "page.yaml"), "utf8");

describe("the page's part of a Sync", { tags: ["smoke"] }, () => {
  test("what the page names that the Sync takes away is said", () => {
    writeFileSync(
      join(site, "src/content", ANT, "page.yaml"),
      `${page()}  - section:\n    id: two\n    items: [2]\n  - note: Hi.\n    id: hi\n    after: 2\n`,
    );
    expect(pagePart(ANT, new Set())).toBeUndefined();
    expect(pagePart(ANT, new Set(["1"]))).toBeUndefined();
    expect(pagePart(ANT, new Set(["2"]))).toEqual({
      file: `src/content/${ANT}/page.yaml`,
      leaving: [
        'block "hi" sits by file 2, which this Sync takes away',
        'section "two" picks file 2, which this Sync takes away',
      ],
    });
  });

  test("a page that can't be read stops a Sync that takes a picture away", () => {
    writeFileSync(join(site, "src/content", ANT, "page.yaml"), "title: [unclosed\n");
    expect(pagePart(ANT, new Set())).toBeUndefined();
    const part = pagePart(ANT, new Set(["2"]));
    expect(part?.file).toBe(`src/content/${ANT}/page.yaml`);
    expect(part?.leaving).toHaveLength(1);
    expect(part?.leaving[0]).toMatch(/^it can't be read, so what it names can't be checked: /);
  });

  test("a run of media that shows a leaving picture is said too", () => {
    // Runs of media are for pages laid out as written, such as a project's.
    const desk = "lab/projects/coffee-table";
    const file = join(site, "src/content", desk, "page.yaml");
    writeFileSync(file, `${readFileSync(file, "utf8")}  - media: [1, 3]\n    id: run\n`);
    expect(pagePart(desk, new Set(["3"]))?.leaving).toEqual([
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
