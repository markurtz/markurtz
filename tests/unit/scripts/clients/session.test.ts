// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// What counts as a link's token, and what the Worker's answers mean.
import { describe, expect, test, vi } from "vitest";
import {
  ask,
  isToken,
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

  test("is nothing for a refused link, and throws when the Worker is in trouble", async () => {
    answer(new Response(null, { status: 403 }));
    expect(await openSession("a.b")).toBeUndefined();
    answer(new Response(null, { status: 429 }));
    expect(await openSession("a.b")).toBeUndefined();
    answer(new Response(null, { status: 500 }));
    await expect(openSession("a.b")).rejects.toThrow("session: 500");
  });

  test("a request with no answer gives nothing instead of throwing", async () => {
    const fetch = answer(new Response("ok"));
    expect((await ask("/x", { method: "HEAD" }))?.ok).toBe(true);
    expect(fetch).toHaveBeenCalledWith("/x", { credentials: "same-origin", method: "HEAD" });
    answer(new TypeError("Failed to fetch"));
    expect(await ask("/x")).toBeUndefined();
  });

  test("a photo's address is under its own link", () => {
    expect(photoUrl({ base: "/b/" } as Session, "p1", "thumb")).toBe("/b/photo/p1/thumb");
  });
});
