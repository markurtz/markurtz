// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The live setup, for end-to-end tests: git has an identity, and the tag rule runs before each
// test. It starts no fake network.
import { describe, expect, test } from "vitest";
import { GIT_IDENTITY } from "../../src/git-identity";
import { useLiveSetup } from "../../src/setup-live";

describe("setup-live", { tags: ["sanity"] }, () => {
  test("git has the test identity", () => {
    expect(useLiveSetup).toBeTypeOf("function");
    expect(process.env["GIT_AUTHOR_EMAIL"]).toBe(GIT_IDENTITY.GIT_AUTHOR_EMAIL);
  });

  test("a request reaches the network: nothing answers it falsely", async () => {
    // No fake server: a request to a host that does not resolve fails as it would for real.
    await expect(fetch("http://unresolvable.invalid/")).rejects.toThrow("fetch failed");
  });
});
