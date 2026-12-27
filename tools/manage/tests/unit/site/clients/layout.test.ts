// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A client gallery's page, as the panel lists and edits it: gallery.yaml's short form as rows,
// written at once over the version read; the long form and edits left waiting by the old media
// window shown as Convert leaves them, written only by Convert, with the old files kept beside.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { parse } from "yaml";
import { CachedExifTool, Caches } from "../../../../src/app/cache.ts";
import { Jobs } from "../../../../src/app/jobs.ts";
import { draftsFile, keepDraft, readDrafts } from "../../../../src/app/page/drafts.ts";
import { appOf, type AppContext, KEY_COOKIE } from "../../../../src/app/server.ts";
import { galleryReader } from "../../../../src/app/status.ts";
import {
  convertLayout,
  discardWaiting,
  type GalleryLayout,
  readLayout,
  writeLayout,
} from "../../../../src/site/clients/layout.ts";
import { Gazetteer } from "../../../../src/meta/places.ts";
import { layoutOf } from "../../../../src/sync/gallery-page.ts";
import { probe } from "../../../../src/sync/make/video.ts";
import { scratch } from "../../../helpers/media.ts";
import { EMPTY as NO_LOCAL, saveLocal } from "../../../helpers/settings.ts";

const LEE = "studio/clients/lee";
const KEY = "launch-key";
const PORT = 5196;
const HEADERS = {
  host: `127.0.0.1:${PORT}`,
  cookie: `${KEY_COOKIE}=${KEY}`,
  "content-type": "application/json",
};
const caches = new Caches();
const tool = new CachedExifTool(caches);

let local = "";
let folder = "";
let file = "";
let api: ReturnType<typeof appOf>;

/** A page laid out the long way, as the old page editor wrote it, with Mark's comments. */
const LONG = `# Lee and Sam's day.
title: Lee wedding # the client's word
date: 2026-06-14
top:
  layout: behind
  covers: [p1]
# Welcome words.
intro: Welcome!
sections:
  # The cake.
  - id: cake
    # its own words
    title: Cake # the hill
    # what it holds
    rule: {scene: [Cake]} # by the water
blocks:
  # Say hi.
  - id: hi
    type: note # a kind
    text: Hi.
    at: {after: p1} # first
  - {id: bye, type: note, text: Bye., at: {after: p1}} # last
`;

const attach = (...paths: string[]): void =>
  saveLocal({ ...NO_LOCAL, albums: { [LEE]: paths.map((path) => ({ path })) } }, local);

beforeEach(() => {
  const d = scratch();
  local = join(d, "settings.yaml");
  folder = join(d, "Lee wedding");
  file = join(folder, "gallery.yaml");
  mkdirSync(folder);
  saveLocal(NO_LOCAL, local);
  attach(folder);
  const ctx: AppContext = {
    key: KEY,
    port: PORT,
    mode: { dev: false },
    localFile: local,
    jobs: new Jobs(() => ({ dev: false })),
    scanner: { tool, places: new Gazetteer(tool), probe, gallery: galleryReader(false) },
  };
  api = appOf(ctx);
});

afterAll(async () => {
  await tool.close();
  caches.close();
});

/** Calls a layout route: its status and answer. */
const call = async (
  path: string,
  body?: unknown,
  method = body === undefined ? "GET" : "POST",
): Promise<{
  status: number;
  body: GalleryLayout & { error?: string; layout?: GalleryLayout };
}> => {
  const res = await api.request(`/api${path}`, {
    method,
    headers: HEADERS,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as GalleryLayout };
};

describe("reading a gallery's page", { tags: ["smoke"] }, () => {
  test("its short form, as rows, under the sections they sit in", async () => {
    writeFileSync(
      file,
      "title: Lee wedding\nbody:\n  - text: Welcome!\n  - section: Cake\n    scene: [Cake]\n  - note: Cake next.\n",
    );
    const { body } = await call(`/clients/layout?path=${LEE}`);
    expect(body).toMatchObject({ gallery: "lee", folder, here: true });
    expect(body.converting).toBeUndefined();
    expect(body.page).toMatchObject({ kind: "gallery", title: "Lee wedding", file });
    expect(Object.keys(body.page?.doc ?? {})).toEqual(["body"]);
    expect(body.page?.rows.map((r) => [r.id, r.kind, r.under])).toEqual([
      ["top", "top", undefined],
      ["body.0", "text", undefined],
      ["body.1", "section", undefined],
      ["body.2", "note", "body.1"],
    ]);
    // A folder with no gallery.yaml has an empty page, named by its folder.
    rmSync(file);
    expect(readLayout(local, LEE)).toMatchObject({
      stamp: "none",
      page: { title: "Lee wedding", rows: [{ id: "top", kind: "top" }] },
    });
  });

  test("the long form is shown as Convert leaves it, and nothing is written", () => {
    writeFileSync(file, LONG);
    const read = readLayout(local, LEE);
    expect(readFileSync(file, "utf8")).toBe(LONG);
    expect(read.converting).toEqual({
      long: true,
      waiting: [],
      skipped: [],
      backups: [join(folder, "gallery.old.yaml")],
    });
    expect(read.page?.doc).toMatchObject({ top: "behind", covers: ["p1"] });
    expect(read.page?.rows.map((r) => r.kind)).toEqual(["top", "text", "note", "note", "section"]);
  });

  test("with no folder, one unplugged, or a file that doesn't read, says so", () => {
    writeFileSync(file, "title: [unclosed\n");
    expect(readLayout(local, LEE).problems?.[0]).toMatch(/gallery\.yaml/);
    writeFileSync(file, "- a\n");
    expect(readLayout(local, LEE).problems).toEqual(["gallery.yaml isn't a map of keys"]);
    writeFileSync(file, "body:\n  - cards: [x]\n");
    expect(readLayout(local, LEE).problems).toEqual(["body: a gallery's page has no cards rows"]);
    writeFileSync(file, "");
    expect(readLayout(local, LEE).page?.rows).toEqual([
      { id: "top", kind: "top", text: "behind", covers: [] },
    ]);
    writeFileSync(draftsFile(local), "not json");
    expect(readLayout(local, LEE).problems?.[0]).toContain("pages.json");
    rmSync(draftsFile(local));
    attach(join(folder, "gone"));
    expect(readLayout(local, LEE)).toEqual({
      gallery: "lee",
      folder: join(folder, "gone"),
      here: false,
      stamp: "none",
    });
    saveLocal(NO_LOCAL, local);
    expect(readLayout(local, LEE)).toEqual({ gallery: "lee", here: false, stamp: "none" });
  });
});

describe("converting a gallery's page", { tags: ["smoke"] }, () => {
  test("keeps the old file beside it, writes the short form, keeps its details' comments", async () => {
    writeFileSync(file, LONG);
    const before = layoutOf(parse(LONG));
    const { status, body } = await call("/clients/layout/convert", {
      path: LEE,
      stamp: readLayout(local, LEE).stamp,
    });
    expect(status).toBe(200);
    expect(readFileSync(join(folder, "gallery.old.yaml"), "utf8")).toBe(LONG);
    const now = readFileSync(file, "utf8");
    expect(now).toContain("title: Lee wedding # the client's word");
    expect(now).toContain("# Lee and Sam's day.");
    // A section's or block's comments go with its row.
    expect(now).toMatch(/# The cake\.\n\s+# its own words\n\s+- section: Cake # the hill/);
    expect(now).toMatch(/# Say hi\.\n\s+- note: Hi\./);
    expect(now).toContain("# last");
    // A comment on a key goes with the key its words went to; the rest above body.
    expect(now).toMatch(/# what it holds\n\s+scene:\s+- Cake\s*# by the water/);
    expect(now).toContain("after: p1 # first");
    // Those with no key of their own in the short form go above body, so none is lost.
    expect(now).toMatch(/# Welcome words\.\n# a kind\nbody:/);
    expect(now).not.toMatch(/^(intro|sections|blocks):/m);
    expect(layoutOf(parse(now))).toEqual(before);
    expect(body.converting).toBeUndefined();
    expect(body.kept).toEqual([join(folder, "gallery.old.yaml")]);
    // Nothing is left to convert; another copy would never go over the first.
    expect(() => convertLayout(local, LEE, body.stamp)).toThrow("in the short form already");
    const again = await call("/clients/layout/convert", { path: LEE, stamp: body.stamp });
    expect([again.status, again.body.error]).toEqual([
      400,
      "its page is in the short form already",
    ]);
    // A page laid out the old way again is kept beside the first copy, never over it.
    writeFileSync(file, LONG);
    expect(readLayout(local, LEE).converting?.backups).toEqual([
      join(folder, "gallery.old-2.yaml"),
    ]);
  });

  test("a kept copy's name goes before the file's own extension, whatever its folders are named", () => {
    const dotted = join(scratch(), "2026.06 Lee");
    mkdirSync(dotted);
    saveLocal({ ...NO_LOCAL, albums: { [LEE]: [{ path: dotted }] } }, local);
    writeFileSync(join(dotted, "gallery.yaml"), LONG);
    const kept = (): readonly string[] | undefined => readLayout(local, LEE).converting?.backups;
    expect(kept()).toEqual([join(dotted, "gallery.old.yaml")]);
    writeFileSync(join(dotted, "gallery.old.yaml"), "");
    expect(kept()).toEqual([join(dotted, "gallery.old-2.yaml")]);
  });

  test("a page of nothing but a comment keeps the comment", async () => {
    writeFileSync(file, "sections: [] # none yet\n");
    convertLayout(local, LEE, readLayout(local, LEE).stamp);
    expect(readFileSync(file, "utf8")).toContain("# none yet");
  });

  test("makes the edits waiting from the old page editor, and keeps their file too", () => {
    writeFileSync(file, LONG);
    keepDraft(local, LEE, {
      base: "old",
      edits: [
        { op: "intro", title: "New intro", text: "Hello again." },
        { op: "remove-section", title: "Gone section", id: "nope" },
      ],
    });
    const drafts = readFileSync(draftsFile(local), "utf8");
    const read = readLayout(local, LEE);
    expect(read.converting).toMatchObject({
      waiting: ["New intro", "Gone section"],
      skipped: [expect.stringMatching(/^Gone section: /)],
      backups: [join(folder, "gallery.old.yaml"), join(local, "..", "pages.old.json")],
      discard: join(local, "..", "pages.old.json"),
    });
    expect(read.page?.doc["body"]).toContainEqual({ text: "Hello again." });
    const done = convertLayout(local, LEE, read.stamp);
    expect(readFileSync(file, "utf8")).toContain("- text: Hello again.");
    expect(readDrafts(local)).toEqual({});
    expect(readFileSync(join(local, "..", "pages.old.json"), "utf8")).toBe(drafts);
    expect(done.converting).toBeUndefined();
    expect(done.kept).toEqual([
      join(folder, "gallery.old.yaml"),
      join(local, "..", "pages.old.json"),
    ]);
  });

  test("a short page with edits waiting converts too, and with no file makes one", () => {
    keepDraft(local, LEE, { base: "old", edits: [{ op: "intro", title: "Intro", text: "Hi." }] });
    const read = readLayout(local, LEE);
    expect(read.converting).toMatchObject({
      long: false,
      backups: [join(local, "..", "pages.old.json")],
    });
    convertLayout(local, LEE, read.stamp);
    expect(readFileSync(file, "utf8")).toBe("body:\n  - text: Hi.\n");
  });

  test("refused: a file changed since, a folder gone, a page that can't be converted", async () => {
    writeFileSync(file, LONG);
    const { stamp } = readLayout(local, LEE);
    writeFileSync(file, `${LONG}\n`);
    const stale = await call("/clients/layout/convert", { path: LEE, stamp });
    expect(stale.status).toBe(409);
    expect(stale.body.layout?.converting?.long).toBe(true);
    expect(existsSync(join(folder, "gallery.old.yaml"))).toBe(false);
    // A page whose short form would lay it out any other way is left alone, and why.
    writeFileSync(
      file,
      "sections:\n  - id: a\n    rule: {scene: [A]}\nblocks:\n  - {id: n, type: note, text: x, at: {end: a}}\n  - {id: m, type: note, text: y, at: {after: p1}}\n",
    );
    const odd = readLayout(local, LEE);
    expect(odd.converting?.problem).toMatch(/./);
    expect(() => convertLayout(local, LEE, odd.stamp)).toThrow("it can't be converted");
    expect(existsSync(join(folder, "gallery.old.yaml"))).toBe(false);
    rmSync(folder, { recursive: true });
    expect(() => convertLayout(local, LEE, "none")).toThrow("isn't plugged in");
    saveLocal(NO_LOCAL, local);
    expect(() => convertLayout(local, LEE, "none")).toThrow("attach its folder first");
  });
});

describe("discarding the waiting edits", { tags: ["smoke"] }, () => {
  test("keeps their file beside it first; with none waiting, refuses", async () => {
    keepDraft(local, LEE, { base: "old", edits: [{ op: "intro", title: "Intro", text: "Hi." }] });
    const drafts = readFileSync(draftsFile(local), "utf8");
    const { body } = await call("/clients/layout/discard", { path: LEE });
    expect(body.converting).toBeUndefined();
    expect(readDrafts(local)).toEqual({});
    expect(readFileSync(join(local, "..", "pages.old.json"), "utf8")).toBe(drafts);
    expect(() => discardWaiting(local, LEE)).toThrow("no edits wait");
  });
});

describe("editing a gallery's page", { tags: ["smoke"] }, () => {
  test("writes only its page's keys, over the version read, keeping comments", async () => {
    writeFileSync(file, "title: Lee wedding # theirs\nbody:\n  - text: Welcome! # first\n");
    const read = readLayout(local, LEE);
    const { status, body } = await call(
      "/clients/layout",
      {
        path: LEE,
        stamp: read.stamp,
        edits: [{ path: ["body", 1], insert: [{ section: "Cake", scene: ["Cake"] }] }],
      },
      "PUT",
    );
    expect(status).toBe(200);
    expect(readFileSync(file, "utf8")).toBe(
      "title: Lee wedding # theirs\nbody:\n  - text: Welcome! # first\n  - section: Cake\n    scene:\n      - Cake\n",
    );
    expect(body.page?.rows.map((r) => r.kind)).toEqual(["top", "text", "section"]);
    const stale = await call(
      "/clients/layout",
      { path: LEE, stamp: read.stamp, edits: [{ path: ["flow"], value: "written" }] },
      "PUT",
    );
    expect(stale.status).toBe(409);
    expect(stale.body.layout?.stamp).toBe(body.stamp);
    // Laid out as written, its sections take no rule but hand picks; a new key goes where gallery.yaml writes it.
    expect(() =>
      writeLayout(local, LEE, body.stamp, [{ path: ["flow"], value: "written" }]),
    ).toThrow("take no other rule");
    writeLayout(local, LEE, body.stamp, [
      { path: ["body", 1, "scene"] },
      { path: ["flow"], value: "written" },
    ]);
    expect(readFileSync(file, "utf8")).toMatch(/^title: .*\nflow: written\nbody:/);
  });

  test("refused: a key that isn't its page's, a page that wouldn't read, one to convert first", async () => {
    const none = readLayout(local, LEE);
    expect(() => writeLayout(local, LEE, none.stamp, [{ path: ["title"], value: "X" }])).toThrow(
      "a gallery's page has no title",
    );
    const odd = await call(
      "/clients/layout",
      { path: LEE, stamp: none.stamp, edits: [{ path: ["cover"], value: "X" }] },
      "PUT",
    );
    expect([odd.status, odd.body.error]).toEqual([400, "a gallery's page has no cover"]);
    expect(() =>
      writeLayout(local, LEE, none.stamp, [{ path: ["body"], value: [{ text: 3 }] }]),
    ).toThrow(/body\.0/);
    expect(() =>
      writeLayout(local, LEE, none.stamp, [{ path: ["flow"], value: "sideways" }]),
    ).toThrow(/flow/);
    writeFileSync(file, "foo: 1\n");
    const flow = (): unknown =>
      writeLayout(local, LEE, readLayout(local, LEE).stamp, [{ path: ["flow"], value: "written" }]);
    expect(flow).toThrow(/^gallery\.yaml: /);
    writeFileSync(file, "title: [unclosed\n");
    expect(flow).toThrow("gallery.yaml");
    // An empty file is an empty page.
    writeFileSync(file, "");
    flow();
    expect(readFileSync(file, "utf8")).toBe("flow: written\n");
    rmSync(file);
    // A note on a page by time sits under a section, or by a photo.
    expect(() =>
      writeLayout(local, LEE, none.stamp, [{ path: ["body"], value: [{ note: "Hi." }] }]),
    ).toThrow("places each row");
    writeLayout(local, LEE, none.stamp, [{ path: ["body"], value: [{ text: "Hi." }] }]);
    expect(readFileSync(file, "utf8")).toBe("body:\n  - text: Hi.\n");
    writeFileSync(file, LONG);
    expect(() =>
      writeLayout(local, LEE, readLayout(local, LEE).stamp, [{ path: ["flow"], value: "written" }]),
    ).toThrow("convert its page first");
  });

  test("a gallery's details can change before its page is converted", async () => {
    writeFileSync(file, LONG);
    const at = "/api/clients/details";
    const read = await api.request(`${at}?path=${LEE}`, { headers: HEADERS });
    expect(await read.json()).toMatchObject({ title: "Lee wedding", date: "2026-06-14" });
    const { stamp } = readLayout(local, LEE);
    await api.request(at, {
      method: "PUT",
      headers: HEADERS,
      body: JSON.stringify({ path: LEE, stamp, set: { place: "Ushuaia" } }),
    });
    expect(readFileSync(file, "utf8")).toContain("place: Ushuaia");
    expect(readFileSync(file, "utf8")).toContain("intro: Welcome!");
  });
});
