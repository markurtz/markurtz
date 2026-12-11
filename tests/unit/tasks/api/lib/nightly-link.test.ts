// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// @vitest-environment node
// The nightly run's dev link: view only, dev's address, and gone in two hours.
import { describe, expect, test } from "vitest";
import { importSecret, verifyToken } from "../../../../../api/src/token";
import {
  DEV_ORIGIN,
  LIFETIME_S,
  nightlyLink,
} from "../../../../../.config/mise/tasks/api/lib/nightly-link";

const SECRET = "a-dev-secret-that-is-long-enough-000000";

describe("nightlyLink", { tags: ["sanity"] }, () => {
  test("is a view-only client link to dev's sample gallery that expires in two hours", async () => {
    const now = Date.now();
    const link = await nightlyLink(SECRET, undefined, now);
    expect(link.startsWith(`${DEV_ORIGIN}/clients/#`)).toBe(true);
    const claims = await verifyToken(link.split("#")[1] ?? "", await importSecret(SECRET), now);
    expect(claims).toMatchObject({ gallery: "sample", kind: "client", download: false });
    expect(claims?.expires).toBe(Math.floor(now / 1000) + LIFETIME_S);
    expect(
      await verifyToken(
        link.split("#")[1] ?? "",
        await importSecret(SECRET),
        now + (LIFETIME_S + 1) * 1000,
      ),
    ).toBeUndefined();
  });

  test("refuses anything that isn't a gallery id", async () => {
    await expect(nightlyLink(SECRET, "../prod")).rejects.toThrow("Not a gallery id");
  });
});
