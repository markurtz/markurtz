// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The panel's calls to the tool, on the site's own address.
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  changeLabel,
  KEEPALIVE_MOST,
  checkPage,
  readAlbumGear,
  readCook,
  readLabels,
  readPage,
  readNames,
  readJson,
  readPages,
  readSettings,
  SITE_API,
  stagePicture,
  writeCook,
  writePage,
  writeSettings,
} from "../../../../src/site/panel/api.ts";

/** Answers every call with this status and body, and keeps what was asked. */
const answer = (status: number, body: unknown, statusText = "Bad") => {
  const calls: [string, RequestInit | undefined][] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push([url, init]);
    return typeof body === "string"
      ? new Response(body, { status, statusText })
      : Response.json(body, { status, statusText });
  });
  return calls;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the panel's calls", { tags: ["smoke"] }, () => {
  test("read a page and every page", async () => {
    const calls = answer(200, { address: "/a/" });
    expect(await readPage("/a b/")).toEqual({ address: "/a/" });
    expect(calls[0]?.[0]).toBe(`${SITE_API}/page?address=%2Fa+b%2F`);
    answer(200, [{ address: "/", title: "Home" }]);
    expect(await readPages()).toEqual([{ address: "/", title: "Home" }]);
    answer(200, { toolkit: [["kreg jig", "Kreg Jig"]] });
    expect(await readNames()).toEqual(new Map([["toolkit", new Map([["kreg jig", "Kreg Jig"]])]]));
  });

  test("say why a read failed, in the server's words or the status's", async () => {
    answer(400, { error: "no such page" });
    await expect(readPage("/a/")).rejects.toThrow("no such page");
    answer(500, "not json", "Server Error");
    await expect(readPages()).rejects.toThrow("Server Error");
    answer(500, { error: 3 }, "Odd");
    await expect(readPages()).rejects.toThrow("Odd");
    await expect(readNames()).rejects.toThrow("Odd");
  });

  test("write, and tell a clash from a refusal", async () => {
    const calls = answer(200, { title: "A" });
    expect(await writePage("/a/", "s1", [{ path: ["title"], value: "A" }])).toEqual({
      ok: true,
      page: { title: "A" },
    });
    expect(calls[0]?.[1]).toMatchObject({ method: "PUT" });
    expect(JSON.parse(String(calls[0]?.[1]?.body))).toEqual({
      address: "/a/",
      stamp: "s1",
      edits: [{ path: ["title"], value: "A" }],
    });
    answer(409, { error: "changed", page: { title: "B" } });
    expect(await writePage("/a/", "s1", [])).toEqual({
      ok: false,
      clash: true,
      page: { title: "B" },
    });
    answer(400, { error: "a page needs a title" });
    expect(await writePage("/a/", "s1", [])).toEqual({
      ok: false,
      clash: false,
      message: "a page needs a title",
    });
    // A clash whose answer can't be read, or brings no page, is said as a refusal.
    answer(409, "<html>", "Conflict");
    expect(await writePage("/a/", "s1", [])).toEqual({
      ok: false,
      clash: false,
      message: "Conflict",
    });
    answer(409, "<html>", "Conflict");
    expect(await writeCook("/a/", "s", "Mix.")).toEqual({
      ok: false,
      clash: true,
      message: "Conflict",
      file: undefined,
    });
  });

  test("a write is sent to outlive the page only while it is small enough to", async () => {
    const calls = answer(200, {});
    await writePage("/a/", "s1", [{ path: ["title"], value: "A" }]);
    expect(calls[0]?.[1]?.keepalive).toBe(true);
    // Past the browser's limit for such a request it would be refused outright: sent plainly.
    await writeCook("/a/", "s", "é".repeat(KEEPALIVE_MOST / 2));
    expect(calls[1]?.[1]?.keepalive).toBeUndefined();
    expect(JSON.parse(String(calls[1]?.[1]?.body))).toMatchObject({ address: "/a/" });
  });

  test("ask whether the site draws a page; a failed call says nothing against it", async () => {
    const calls = answer(200, { ok: false, problem: "no" });
    expect(await checkPage("/a/")).toEqual({ ok: false, problem: "no" });
    expect(calls[0]?.[0]).toBe(`${SITE_API}/check?address=%2Fa%2F`);
    answer(500, { error: "down" });
    expect(await checkPage("/a/")).toEqual({ ok: true });
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("offline");
    });
    expect(await checkPage("/a/")).toEqual({ ok: true });
  });
});

describe("an album's gear", { tags: ["smoke"] }, () => {
  test("is read from the media routes, by the album", async () => {
    const calls = answer(200, { camera: "EOS R8 and Apple iPhone 15 Pro" });
    expect(await readAlbumGear("studio/albums/antarctica")).toEqual({
      camera: "EOS R8 and Apple iPhone 15 Pro",
    });
    expect(calls[0]?.[0]).toBe("/_manage/api/albums/gear?id=studio%2Falbums%2Fantarctica");
  });
});

describe("the settings and Cooklang calls", { tags: ["smoke"] }, () => {
  test("read site.yaml and a page's Cooklang, or say why not", async () => {
    answer(200, { raw: {}, stamp: "s" });
    expect(await readSettings()).toEqual({ raw: {}, stamp: "s" });
    const calls = answer(200, { text: "Mix." });
    expect(await readCook("/a/")).toEqual({ text: "Mix." });
    expect(calls[0]?.[0]).toBe(`${SITE_API}/cook?address=%2Fa%2F`);
    answer(500, { error: "down" });
    await expect(readSettings()).rejects.toThrow("down");
    await expect(readCook("/a/")).rejects.toThrow("down");
  });

  test("write them, giving back the file now, a clash with the file as it is, or why not", async () => {
    const calls = answer(200, { text: "Mix.\n" });
    expect(await writeCook("/a/", "s", "Mix.")).toEqual({ ok: true, file: { text: "Mix.\n" } });
    expect(calls[0]?.[1]).toMatchObject({ method: "PUT", keepalive: true });
    expect(JSON.parse(String(calls[0]?.[1]?.body))).toEqual({
      address: "/a/",
      stamp: "s",
      text: "Mix.",
    });
    answer(409, { error: "changed", settings: { stamp: "t" } });
    expect(await writeSettings("s", [{ path: ["weights", "x"], value: 1 }])).toEqual({
      ok: false,
      clash: true,
      message: "changed",
      file: { stamp: "t" },
    });
    answer(400, { error: "no place" });
    expect(await writeSettings("s", [])).toEqual({ ok: false, clash: false, message: "no place" });
    // A clash that gives no reason says its status, not "undefined".
    answer(409, {}, "Conflict");
    expect(await writeSettings("s", [])).toMatchObject({ clash: true, message: "Conflict" });
  });

  test("a call with a body keeps the headers it was given", async () => {
    const calls = answer(200, {});
    await readJson("/x", { method: "POST", body: "{}", headers: { "X-Mine": "1" } });
    expect(calls[0]?.[1]?.headers).toEqual({ "X-Mine": "1", "Content-Type": "application/json" });
    await readJson("/x", { headers: { "X-Mine": "1" } });
    expect(calls[1]?.[1]?.headers).toEqual({ "X-Mine": "1" });
  });
});

describe("the labels calls", { tags: ["smoke"] }, () => {
  test("read the labels and change one, or say why not", async () => {
    answer(200, { lists: [], stamp: "s" });
    expect(await readLabels()).toEqual({ lists: [], stamp: "s" });
    answer(500, { error: "down" });
    await expect(readLabels()).rejects.toThrow("down");
    const calls = answer(200, { lists: [], stamp: "t", changed: 2 });
    expect(await changeLabel("s", "a.b", { from: "x", to: "y" })).toEqual({
      ok: true,
      file: { lists: [], stamp: "t", changed: 2 },
    });
    expect(calls[0]?.[0]).toBe(`${SITE_API}/labels`);
  });
});

describe("the stage call", { tags: ["smoke"] }, () => {
  test("sends the page's address and the file, and says why not", async () => {
    const calls = answer(200, { n: 3, gaps: [] });
    const file = new File(["x"], "a.jpg");
    expect(await stagePicture("/a/", file)).toEqual({ n: 3, gaps: [] });
    // The file goes as the body, its page and name in the address.
    expect(calls[0]?.[0]).toBe(`${SITE_API}/stage?address=%2Fa%2F&name=a.jpg`);
    expect(calls[0]?.[1]?.body).toBe(file);
    answer(400, { error: "a.jpg can't go on talk/a" });
    await expect(stagePicture("/a/", file)).rejects.toThrow("can't go on");
  });
});
