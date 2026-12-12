// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import {
  fromBase64Url,
  importSecret,
  LINK_ID,
  newLinkId,
  signToken,
  toBase64Url,
  verifyToken,
  type Claims,
} from "../src/token.ts";
import { SECRET } from "./fakes.ts";

const claims: Claims = { id: newLinkId(), gallery: "sample", kind: "client", download: true };

describe("tokens", () => {
  it("round-trips claims", async () => {
    const key = await importSecret(SECRET);
    expect(await verifyToken(await signToken(claims, key), key)).toEqual(claims);
  });

  it("makes ids of the expected shape", () => {
    expect(newLinkId()).toMatch(LINK_ID);
    expect(newLinkId()).not.toBe(newLinkId());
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

  it("refuses a short secret", async () => {
    await expect(importSecret("short")).rejects.toThrow(/at least/);
  });

  it("decodes only base64url", () => {
    expect(fromBase64Url("a+b/")).toBeUndefined();
    expect(fromBase64Url(toBase64Url(new Uint8Array([250, 251, 252])))).toEqual(
      new Uint8Array([250, 251, 252]),
    );
  });
});
