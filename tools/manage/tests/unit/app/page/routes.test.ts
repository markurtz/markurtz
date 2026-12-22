// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Page view's routes and the Sync that writes their edits: an album's page and the edits
// waiting for it, kept in pages.json beside the settings; a Sync lists them, writes them into
// page.yaml (with no folder attached too) and forgets them, or says why it can't.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, test, vi } from "vitest";
import { EMPTY as NO_LOCAL, saveLocal } from "../../../../src/app/albums/local.ts";
import { CachedExifTool, Caches } from "../../../../src/app/cache.ts";
import { Jobs } from "../../../../src/app/jobs.ts";
import type { PageDraft } from "../../../../src/app/page/edits.ts";
import { draftsFile, readDrafts } from "../../../../src/app/page/routes.ts";
import { appOf, type AppContext, KEY_COOKIE } from "../../../../src/app/server.ts";
import { pagePart, type Planned, runAlbum } from "../../../../src/app/sync/plan.ts";
import { galleryReader } from "../../../../src/app/status.ts";
import { Gazetteer } from "../../../../src/meta/places.ts";
import { InputError } from "../../../../src/shared/job.ts";
import { probe } from "../../../../src/sync/make/video.ts";
import { scratch } from "../../../helpers/media.ts";
import { imageEntry, putRecord, siteCopy } from "../../../helpers/site.ts";

const KEY = "launch-key";
const PORT = 5198;
const caches = new Caches();
const tool = new CachedExifTool(caches);
const ANT = "studio/albums/antarctica";
const TALK = "professional/speaking/what-survives-compression";

let site = "";
let local = "";
let ctx: AppContext;
let app: ReturnType<typeof appOf>;

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MEDIA_SITE", site);
  vi.stubEnv("MEDIA_DRIVER", "");
  vi.stubEnv("CI", "");
  const d = scratch();
  mkdirSync(join(d, "pics"));
  local = join(d, "settings.yaml");
  saveLocal(NO_LOCAL, local);
  ctx = {
    key: KEY,
    port: PORT,
    mode: { dev: false },
    localFile: local,
    jobs: new Jobs(() => ({ dev: false })),
    scanner: { tool, places: new Gazetteer(tool), probe, gallery: galleryReader(false) },
  };
  app = appOf(ctx);
  putRecord(site, ANT, {
    kind: "album",
    next: 4,
    files: [1, 2, 3].map((n) => imageEntry(n)),
    runs: [],
  });
  return () => vi.unstubAllEnvs();
});

afterAll(async () => {
  await tool.close();
  caches.close();
});

/** Calls the API as the page does; the JSON answer, or the error's words. */
const call = async <T = Record<string, unknown>>(
  path: string,
  body?: unknown,
  method = body === undefined ? "GET" : "POST",
): Promise<T> => {
  const res = await app.request(`/api${path}`, {
    method,
    headers: {
      host: `127.0.0.1:${PORT}`,
      cookie: `${KEY_COOKIE}=${KEY}`,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(json.error);
  return json;
};

interface State {
  page: { kind: string; stamp: string; file?: string };
  draft?: PageDraft;
}

interface SyncPreview {
  id: string;
  sync: { page?: { file: string; edits: string[]; refused?: string }; send: unknown[] };
}

const page = (): string => readFileSync(join(site, "src/content", ANT, "page.yaml"), "utf8");

describe("the Page view's routes", { tags: ["smoke"] }, () => {
  test("an album's page with its waiting edits, kept and forgotten", async () => {
    const read = await call<State>(`/page?id=${ANT}`);
    expect(read.page).toMatchObject({ kind: "page", file: `src/content/${ANT}/page.yaml` });
    expect(read).not.toHaveProperty("draft");
    const draft: PageDraft = {
      base: read.page.stamp,
      edits: [{ op: "intro", title: "Intro", text: "New words." }],
    };
    const kept = await call<State>("/page/draft", { album: ANT, draft }, "PUT");
    expect(kept.draft).toEqual(draft);
    expect(readDrafts(local)).toEqual({ [ANT]: draft });
    expect((await call<State>(`/page?id=${ANT}`)).draft).toEqual(draft);
    const gone = await call<State>("/page/draft", { album: ANT, draft: null }, "PUT");
    expect(gone).not.toHaveProperty("draft");
    expect(readDrafts(local)).toEqual({});
  });

  test("refused: edits for an item with no page, edits that aren't right, a broken file", async () => {
    const draft = { base: "s", edits: [{ op: "intro", title: "Intro", text: "x" }] };
    await expect(call("/page/draft", { album: TALK, draft }, "PUT")).rejects.toThrow(
      `${TALK} has no page to lay out`,
    );
    await expect(
      call("/page/draft", { album: ANT, draft: { base: "s", edits: [{ op: "nope" }] } }, "PUT"),
    ).rejects.toThrow("edits.0");
    writeFileSync(draftsFile(local), "{");
    await expect(call(`/page?id=${ANT}`)).rejects.toThrow("pages.json");
  });
});

describe("a client gallery's page", { tags: ["smoke"] }, () => {
  test("is read from and kept for the gallery's folder", async () => {
    const folder = join(local, "..", "pics", "Lee wedding");
    mkdirSync(folder);
    const LEE = "studio/clients/lee";
    saveLocal({ ...NO_LOCAL, albums: { [LEE]: [{ path: folder, skip: [] }] } }, local);
    const read = await call<State & { page: { head: { title?: string } } }>(`/page?id=${LEE}`);
    expect(read.page).toMatchObject({ kind: "page", file: join(folder, "gallery.yaml") });
    expect(read.page.head.title).toBe("Lee wedding");
    const draft: PageDraft = {
      base: read.page.stamp,
      edits: [{ op: "intro", title: "Intro", text: "Hello." }],
    };
    expect((await call<State>("/page/draft", { album: LEE, draft }, "PUT")).draft).toEqual(draft);
    expect((await call<State>("/page?id=studio/clients/kim")).page.kind).toBe("none");
  });

  test("is read from a folder that is plugged in, and refused while none is", async () => {
    const LEE = "studio/clients/lee";
    const gone = join(local, "..", "Unplugged");
    const here = join(local, "..", "pics");
    saveLocal({ ...NO_LOCAL, albums: { [LEE]: [{ path: gone, skip: [] }] } }, local);
    expect((await call<State>(`/page?id=${LEE}`)).page).toMatchObject({
      problems: [`${gone} isn't plugged in`],
    });
    saveLocal(
      {
        ...NO_LOCAL,
        albums: {
          [LEE]: [
            { path: gone, skip: [] },
            { path: here, skip: [] },
          ],
        },
      },
      local,
    );
    expect((await call<State>(`/page?id=${LEE}`)).page).toMatchObject({
      file: join(here, "gallery.yaml"),
      problems: [],
    });
  });
});

describe("a Sync writes the page's edits", { tags: ["smoke"], timeout: 60_000 }, () => {
  test("with no folder attached: listed, written, forgotten", async () => {
    const { page: read } = await call<State>(`/page?id=${ANT}`);
    const draft: PageDraft = {
      base: read.stamp,
      edits: [
        { op: "top", title: "Covers: 2, 1", covers: [2, 1] },
        {
          op: "add-block",
          title: "Note before file 3",
          block: { id: "note-1", type: "note", text: "Hi.", at: { before: 3 } },
        },
      ],
    };
    await call("/page/draft", { album: ANT, draft }, "PUT");
    const shown = await call<SyncPreview>("/album-sync/preview", { album: ANT });
    expect(shown.sync.page).toEqual({
      file: `src/content/${ANT}/page.yaml`,
      edits: ["Covers: 2, 1", "Note before file 3"],
    });
    expect(shown.sync.send).toEqual([]);
    const done = await call<{ done: { page: { written: boolean } } }>(`/cloud/${shown.id}/run`, {});
    expect(done.done.page.written).toBe(true);
    expect(page()).toContain("covers: [2, 1]");
    expect(page()).toContain("  - note: Hi.\n    id: note-1\n    before: 3\n");
    expect(readDrafts(local)).toEqual({});
    expect(await call("/awaiting")).toEqual([ANT]);
  });

  test("a page changed since the edits: the Sync says so and leaves it", async () => {
    const { page: read } = await call<State>(`/page?id=${ANT}`);
    const draft: PageDraft = {
      base: read.stamp,
      edits: [{ op: "intro", title: "Intro", text: "Mine." }],
    };
    await call("/page/draft", { album: ANT, draft }, "PUT");
    writeFileSync(
      join(site, "src/content", ANT, "page.yaml"),
      page().replace(/^ {2}- text: .*$/m, "  - text: Changed by hand."),
    );
    const shown = await call<SyncPreview>("/album-sync/preview", { album: ANT });
    expect(shown.sync.page?.refused).toContain("changed since these page edits were made");
    const before = page();
    await call(`/cloud/${shown.id}/run`, {});
    expect(page()).toBe(before);
    expect(readDrafts(local)).toEqual({ [ANT]: draft });
  });

  test("with no edits and no folder, there is nothing to sync", async () => {
    await expect(call("/album-sync/preview", { album: ANT })).rejects.toThrow(
      "has no folder attached",
    );
  });
});

describe("the page's part of a Sync", { tags: ["smoke"] }, () => {
  test("what the page names that the Sync takes away is said, with edits or without", async () => {
    const { page: read } = await call<State>(`/page?id=${ANT}`);
    writeFileSync(
      join(site, "src/content", ANT, "page.yaml"),
      `${page()}  - section:\n    id: two\n    items: [2]\n  - note: Hi.\n    id: hi\n    after: 2\n`,
    );
    expect(pagePart(ANT, undefined, undefined, new Set())).toBeUndefined();
    expect(pagePart(ANT, undefined, undefined, new Set(["2"]))).toEqual({
      ok: false,
      view: {
        file: `src/content/${ANT}/page.yaml`,
        edits: [],
        leaving: [
          'block "hi" sits by file 2, which this Sync takes away',
          'section "two" picks file 2, which this Sync takes away',
        ],
      },
    });
    const fresh = (await call<State>(`/page?id=${ANT}`)).page.stamp;
    expect(fresh).not.toBe(read.stamp);
    const draft: PageDraft = {
      base: fresh,
      edits: [{ op: "remove-block", title: "Delete the note", id: "hi" }],
    };
    expect(pagePart(ANT, draft, undefined, new Set(["2"]))).toMatchObject({ ok: false });
    expect(pagePart(ANT, draft, undefined, new Set(["2"]))?.view.leaving).toEqual([
      'section "two" picks file 2, which this Sync takes away',
    ]);
  });

  test("a run of media that shows a leaving picture is said too", () => {
    // Runs of media are for pages laid out as written, such as a project's.
    const desk = "lab/projects/coffee-table";
    const file = join(site, "src/content", desk, "page.yaml");
    writeFileSync(file, `${readFileSync(file, "utf8")}  - media: [1, 3]\n    id: run\n`);
    expect(pagePart(desk, undefined, undefined, new Set(["3"]))?.view.leaving).toEqual([
      'block "run" shows file 3, which this Sync takes away',
    ]);
  });

  test("a cover the Sync takes away goes from the page with it, and its edits still go", async () => {
    writeFileSync(join(site, "src/content", ANT, "page.yaml"), `${page()}covers: [3, 1]\n`);
    const { page: read } = await call<State>(`/page?id=${ANT}`);
    const draft: PageDraft = {
      base: read.stamp,
      edits: [{ op: "intro", title: "Intro", text: "Covers change." }],
    };
    const after = {
      kind: "album",
      next: 4,
      files: [1, 2].map((n) => imageEntry(n)),
      runs: [],
    } as unknown as Parameters<typeof pagePart>[2];
    const gone = new Set(["3"]);
    expect(pagePart(ANT, draft, after, gone)).toMatchObject({ ok: true });
    const planned = {
      view: { album: ANT },
      plan: undefined,
      removing: undefined,
      page: draft,
      after,
      leaving: gone,
    } as unknown as Planned;
    await runAlbum(planned, {}, () => {});
    expect(page()).toContain("  - text: Covers change.\n");
    expect(page()).toMatch(/covers:\s*\[\s*1\s*\]|covers:\n\s*- 1\n/);
  });

  test("a page waits while its send fails, and is written once the Sync goes", async () => {
    const { page: read } = await call<State>(`/page?id=${ANT}`);
    const draft: PageDraft = {
      base: read.stamp,
      edits: [{ op: "intro", title: "Intro", text: "Written last." }],
    };
    const told: string[] = [];
    const planned = {
      view: { album: ANT },
      plan: { items: [{ kind: "nonsense" }] },
      removing: undefined,
      page: draft,
      after: undefined,
    } as unknown as Planned;
    const before = page();
    await expect(runAlbum(planned, {}, (w) => told.push(w.file))).rejects.toThrow(/\w/);
    expect(told).toEqual([]);
    expect(page()).toBe(before);
    await runAlbum({ ...planned, plan: undefined }, {}, (w) => told.push(w.file));
    expect(told).toEqual([`src/content/${ANT}/page.yaml`]);
    expect(page()).toContain("  - text: Written last.\n");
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
    await expect(runAlbum({ ...planned, plan: undefined }, job, () => {})).rejects.toThrow(
      InputError,
    );
    expect(begun).toEqual([]);
    await expect(runAlbum(planned, job, () => {})).rejects.toThrow(InputError);
    expect(begun).toEqual(["begun"]);
  });

  test("a page that names a leaving picture stops the Sync before anything goes", async () => {
    const planned = {
      view: { album: ANT, page: { file: "page.yaml", edits: [], leaving: ["block x"] } },
      plan: { items: [{ kind: "nonsense" }] },
      removing: undefined,
    } as unknown as Planned;
    await expect(runAlbum(planned, {}, () => {})).rejects.toThrow("page.yaml: block x");
  });
});
