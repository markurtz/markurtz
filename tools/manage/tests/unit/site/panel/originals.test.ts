// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A page's held edits as Publish writes them: looked at first, then only what was looked at.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { filesOf, lookAt, writeLooked } from "../../../../src/site/panel/originals.ts";
import { forgetKept, type Held, heldFor, keep } from "../../../../src/site/panel/pictures/model.ts";

const ALBUM = "studio/albums/ice";

/** An edit of these files' titles. */
const titled = (title: string, ...files: string[]): Held => ({
  title,
  edit: { files, set: { title } },
});

/** What each run of the preview answers, and every call made. */
let failed: { file: string; error: string }[] = [];
let calls: { path: string; body: unknown }[] = [];
let held: Held[] = [];

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

beforeEach(() => {
  failed = [];
  calls = [];
  held = [titled("Seal", "/f/a.jpg", "/f/b.jpg")];
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
    calls.push({ path: url, body });
    if (url.includes("/run")) return json({ title: "Seal", done: { written: 1, failed } });
    if (url.endsWith("/edits"))
      return json({
        id: "p1",
        changes: [
          { file: "/f/a.jpg", field: "title", from: "", to: "Seal" },
          { file: "/f/a.jpg", field: "alt", from: "", to: "A seal" },
          { file: "/f/b.jpg", field: "title", from: "", to: "Seal" },
        ],
      });
    return json({ held, version: "v1", waiting: [], changes: [] });
  });
});

afterEach(() => {
  forgetKept();
  vi.unstubAllGlobals();
});

describe("a page's held edits, written by Publish", { tags: ["sanity"] }, () => {
  test("a look writes nothing and names each file once", async () => {
    const waiting = await lookAt(ALBUM);
    expect(waiting.held.map((h) => h.title)).toEqual(["Seal"]);
    expect(filesOf(waiting)).toEqual(["a.jpg", "b.jpg"]);
    expect(calls.filter((c) => c.path.includes("/run"))).toEqual([]);
  });

  test("only what was looked at is written: an edit held since stays, and so does a file that failed", async () => {
    const waiting = await lookAt(ALBUM);
    const since = titled("Whale", "/f/c.jpg");
    keep(ALBUM, (k) => ({ ...k, held: [...k.held, since] }));
    failed = [{ file: "/f/b.jpg", error: "locked" }];
    expect(await writeLooked(waiting)).toEqual({ files: ["b.jpg"], site: [] });
    expect(calls.filter((c) => c.path.includes("/run")).map((c) => c.path)).toEqual([
      expect.stringContaining("/previews/p1/run"),
    ]);
    expect(heldFor(ALBUM).map((h) => [h.title, h.edit.files])).toEqual([
      ["Seal", ["/f/b.jpg"]],
      ["Whale", ["/f/c.jpg"]],
    ]);
  });
});
