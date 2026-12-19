// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The shared setup: the fake network answers only what a test asks it to, and git has an
// identity.
import { http, HttpResponse } from "msw";
import { describe, expect, test } from "vitest";
import { GIT_IDENTITY } from "../../src/git-identity";
import { server } from "../../src/setup-node";

describe("setup-node", { tags: ["sanity"] }, () => {
  test("a request gets the answer a test gave it", async () => {
    server.use(http.get("https://example.test/a", () => HttpResponse.text("a")));
    expect(await (await fetch("https://example.test/a")).text()).toBe("a");
  });

  test("a request no test answered fails, so nothing reaches the real network", async () => {
    await expect(fetch("https://example.test/unanswered")).rejects.toThrow(/./u);
  });

  test("git has the test identity", () => {
    expect(process.env["GIT_AUTHOR_EMAIL"]).toBe(GIT_IDENTITY.GIT_AUTHOR_EMAIL);
  });
});
