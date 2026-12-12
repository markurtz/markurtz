// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Link tokens: what goes in comes back out, and an altered, expired or wrongly signed one is refused.
import { describe, expect, it } from "vitest";
import {
  fromBase64Url,
  importSecret,
  LINK_ID,
  newLinkId,
  signToken,
  toBase64Url,
  verifyToken,
  type Claims,
} from "../../src/token";

/** A signing secret for tests only. */
const SECRET = "test-secret-test-secret-test-secret-0123";

const claims: Claims = { id: newLinkId(), gallery: "sample", kind: "client", download: true };

describe("tokens", { tags: ["sanity"] }, () => {
  it("round-trips claims", async () => {
    const key = await importSecret(SECRET);
    expect(await verifyToken(await signToken(claims, key), key)).toEqual(claims);
  });

  it("makes ids of the expected shape", () => {
    expect(newLinkId()).toMatch(LINK_ID);
    expect(newLinkId()).not.toBe(newLinkId());
  });

  it("makes no id a command line would take for a flag", () => {
    const ids = Array.from({ length: 2000 }, newLinkId);
    expect(ids.filter((id) => id.startsWith("-"))).toEqual([]);
  });

  it("refuses an altered token", async () => {
    const key = await importSecret(SECRET);
    const token = await signToken(claims, key);
    const [body, sig] = token.split(".") as [string, string];
    const forged = toBase64Url(
      new TextEncoder().encode(JSON.stringify({ v: 1, i: claims.id, g: "other", k: "c", d: 1 })),
    );
    expect(await verifyToken(`${forged}.${sig}`, key)).toBeUndefined();
    expect(await verifyToken(`${body}.${sig.slice(0, -2)}AA`, key)).toBeUndefined();
    expect(await verifyToken(`${body}.${sig}.x`, key)).toBeUndefined();
    expect(await verifyToken("nonsense", key)).toBeUndefined();
  });

  it("refuses a token signed with another secret", async () => {
    const token = await signToken(claims, await importSecret(`${SECRET}-other`));
    expect(await verifyToken(token, await importSecret(SECRET))).toBeUndefined();
  });

  it("refuses an expired token", async () => {
    const key = await importSecret(SECRET);
    const token = await signToken({ ...claims, expires: 1000 }, key);
    expect(await verifyToken(token, key, 999_000)).toMatchObject({ expires: 1000 });
    expect(await verifyToken(token, key, 1_000_000)).toBeUndefined();
  });

  it("refuses a share without a parent, and a client link with one", async () => {
    const key = await importSecret(SECRET);
    expect(
      await verifyToken(await signToken({ ...claims, kind: "share" }, key), key),
    ).toBeUndefined();
    expect(
      await verifyToken(await signToken({ ...claims, parent: newLinkId() }, key), key),
    ).toBeUndefined();
  });

  it.each([
    ["not JSON", "nope"],
    ["not an object", "3"],
    ["null", "null"],
    ["another version", { v: 2 }],
    ["no id", { i: undefined }],
    ["a bad id", { i: "short" }],
    ["no gallery", { g: undefined }],
    ["a bad gallery", { g: "Not A Gallery" }],
    ["another kind", { k: "x" }],
    ["another right", { d: 2 }],
    ["a bad expiry", { e: "soon" }],
    ["a share of a bad link", { k: "s", p: "short" }],
  ])("refuses a signed token that says %s", async (_, change) => {
    const key = await importSecret(SECRET);
    const wire = { v: 1, i: claims.id, g: "sample", k: "c", d: 1 };
    const text = typeof change === "string" ? change : JSON.stringify({ ...wire, ...change });
    const body = toBase64Url(new TextEncoder().encode(text));
    const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
    expect(await verifyToken(`${body}.${toBase64Url(new Uint8Array(sig))}`, key)).toBeUndefined();
  });

  it("carries a share's parent and a view-only right", async () => {
    const key = await importSecret(SECRET);
    const share: Claims = { ...claims, kind: "share", download: false, parent: newLinkId() };
    expect(await verifyToken(await signToken(share, key), key)).toEqual(share);
  });

  it("refuses a token too long to be one, or with a part that isn't base64url", async () => {
    const key = await importSecret(SECRET);
    expect(await verifyToken(`${"a".repeat(600)}.ab`, key)).toBeUndefined();
    expect(await verifyToken("ab.+", key)).toBeUndefined();
    expect(await verifyToken("+.ab", key)).toBeUndefined();
  });

  it("refuses a short secret", async () => {
    await expect(importSecret("short")).rejects.toThrow(/at least/);
  });

  it("decodes only base64url", () => {
    expect(fromBase64Url("a+b/")).toBeUndefined();
    // Allowed letters, but no bytes encode to one letter.
    expect(fromBase64Url("a")).toBeUndefined();
    expect(fromBase64Url(toBase64Url(new Uint8Array([250, 251, 252])))).toEqual(
      new Uint8Array([250, 251, 252]),
    );
  });
});
