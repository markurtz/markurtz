// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// What counts as a link's token, and what the Worker's answers mean.
import { describe, expect, test, vi } from "vitest";
import {
  ask,
  isToken,
  linkAlive,
  openSession,
  photoUrl,
  type Session,
} from "../../../../src/scripts/clients/session";

const answer = (response: Response | Error) => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

describe("a session", { tags: ["sanity"] }, () => {
  test.each([
    ["eyJ2IjoxfQ.c2ln_-", true],
    ["main", false],
    ["part-party", false],
    ["", false],
    ["a.b.c", false],
  ])("%s is a token: %s", (text, is) => {
    expect(isToken(text)).toBe(is);
  });

  test("is nothing for a refused link, and throws when the Worker is busy or in trouble", async () => {
    answer(new Response(null, { status: 403 }));
    expect(await openSession("a.b")).toBeUndefined();
    // Too many tries is not a dead link: the page offers to try again and keeps the saved link.
    answer(new Response(null, { status: 429 }));
    await expect(openSession("a.b")).rejects.toThrow("session: 429");
    answer(new Response(null, { status: 500 }));
    await expect(openSession("a.b")).rejects.toThrow("session: 500");
  });

  test("a link is alive on a yes, gone on a plain no, and unknown on anything else", async () => {
    const fetch = answer(new Response(null, { status: 204 }));
    expect(await linkAlive("a.b")).toBe(true);
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/clients\/api\/alive$/);
    // Asking opens nothing: a GET that sends no cookie.
    expect(init.method).toBeUndefined();
    expect(init.credentials).toBe("omit");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer a.b");
    answer(new Response(null, { status: 403 }));
    expect(await linkAlive("a.b")).toBe(false);
    answer(new Response(null, { status: 404 }));
    await expect(linkAlive("a.b")).rejects.toThrow("alive: 404");
    answer(new Response(null, { status: 429 }));
    await expect(linkAlive("a.b")).rejects.toThrow("alive: 429");
  });

  test("a request with no answer gives nothing instead of throwing", async () => {
    const fetch = answer(new Response("ok"));
    expect((await ask("/x", { method: "HEAD" }))?.ok).toBe(true);
    expect(fetch).toHaveBeenCalledWith("/x", { credentials: "same-origin", method: "HEAD" });
    answer(new TypeError("Failed to fetch"));
    expect(await ask("/x")).toBeUndefined();
  });

  test("a photo's address is under its own link", () => {
    const s = {
      base: "/b/",
      gallery: { photos: [{ id: "p1" }, { id: "p2", fp: "0123456789abcdef0123" }] },
    } as unknown as Session;
    expect(photoUrl(s, "p1", "thumb")).toBe("/b/photo/p1/thumb");
    // A fingerprint in the address: a re-edit, with the same id, is a new address.
    expect(photoUrl(s, "p2", "web")).toBe("/b/photo/p2/web?v=0123456789ab");
  });
});
