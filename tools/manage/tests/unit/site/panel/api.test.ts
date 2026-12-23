// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The panel's calls to the tool, on the site's own address.
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  checkPage,
  readPage,
  readPages,
  SITE_API,
  writePage,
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
  });

  test("say why a read failed, in the server's words or the status's", async () => {
    answer(400, { error: "no such page" });
    await expect(readPage("/a/")).rejects.toThrow("no such page");
    answer(500, "not json", "Server Error");
    await expect(readPages()).rejects.toThrow("Server Error");
    answer(500, { error: 3 }, "Odd");
    await expect(readPages()).rejects.toThrow("Odd");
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
