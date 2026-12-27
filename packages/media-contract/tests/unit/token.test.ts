// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Link tokens: what goes in comes back out, and an altered, expired or wrongly signed one is refused.
import { describe, expect, test } from "vitest";
import {
  claimsIn,
  importSecret,
  LINK_ID,
  MAX_TOKEN_LENGTH,
  newLinkId,
  sharing,
  signToken,
  verifyToken,
  type Claims,
} from "../../src/token";

/** A signing secret for tests only. */
const SECRET = "test-secret-test-secret-test-secret-0123";

/** Link ids the tests name, fixed so a failure reads the same on every run. */
const CLIENT_ID = "client-link-0001";
const SHARE_ID = "shared-link-0002";
const OTHER_ID = "another-link-003";

const claims: Claims = {
  id: CLIENT_ID,
  gallery: "sample",
  kind: "client",
  download: true,
  shareOne: true,
  shareSets: true,
};

/** A share link of the gallery, made from the client link. */
const shareOf = (): Claims => ({
  id: SHARE_ID,
  gallery: "sample",
  kind: "share",
  download: false,
  parent: claims.id,
});

/** Text or bytes as base64url, as Node writes it. */
const toBase64Url = (data: string | Uint8Array): string => Buffer.from(data).toString("base64url");

/** A token signed over any short form, as a link sent before, or a broken one, would be. */
const signedWire = async (key: CryptoKey, wire: Record<string, unknown>): Promise<string> => {
  const body = toBase64Url(JSON.stringify(wire));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  return `${body}.${toBase64Url(sig)}`;
};

describe("tokens", { tags: ["sanity"] }, () => {
  test("round-trips claims", async () => {
    const key = await importSecret(SECRET);
    expect(await verifyToken(await signToken(claims, key), key)).toEqual(claims);
  });

  test("makes ids of the expected shape", () => {
    expect(newLinkId()).toMatch(LINK_ID);
    expect(newLinkId()).not.toBe(newLinkId());
  });

  test("makes no id a command line would take for a flag", () => {
    const ids = Array.from({ length: 2000 }, newLinkId);
    expect(ids.filter((id) => id.startsWith("-"))).toEqual([]);
  });

  test("refuses an altered token", async () => {
    const key = await importSecret(SECRET);
    const token = await signToken(claims, key);
    const [body, sig] = token.split(".") as [string, string];
    const forged = toBase64Url(JSON.stringify({ v: 1, i: claims.id, g: "other", k: "c", d: 1 }));
    expect(await verifyToken(`${forged}.${sig}`, key)).toBeUndefined();
    expect(await verifyToken(`${body}.${sig.slice(0, -2)}AA`, key)).toBeUndefined();
    expect(await verifyToken(`${body}.${sig}.x`, key)).toBeUndefined();
    expect(await verifyToken("nonsense", key)).toBeUndefined();
  });

  test("refuses a token signed with another secret", async () => {
    const token = await signToken(claims, await importSecret(`${SECRET}-other`));
    expect(await verifyToken(token, await importSecret(SECRET))).toBeUndefined();
  });

  test("refuses an expired token", async () => {
    const key = await importSecret(SECRET);
    const token = await signToken({ ...claims, expires: 1000 }, key);
    expect(await verifyToken(token, key, 999_000)).toMatchObject({ expires: 1000 });
    expect(await verifyToken(token, key, 1_000_000)).toBeUndefined();
  });

  test("refuses a share without a parent, and a client link with one", async () => {
    const key = await importSecret(SECRET);
    const share = { v: 2, i: SHARE_ID, g: "sample", k: "s", d: 0 };
    expect(await verifyToken(await signedWire(key, share), key)).toBeUndefined();
    const client = { v: 2, i: CLIENT_ID, g: "sample", k: "c", d: 1, o: 1, m: 1, p: OTHER_ID };
    expect(await verifyToken(await signedWire(key, client), key)).toBeUndefined();
  });

  test("signs no claims a link couldn't open with", async () => {
    const key = await importSecret(SECRET);
    const { parent: _, ...orphan } = shareOf();
    const refused = "these claims are not ones a link can hold";
    await expect(signToken(orphan, key)).rejects.toThrow(refused);
    await expect(signToken({ ...claims, parent: OTHER_ID }, key)).rejects.toThrow(refused);
    await expect(signToken({ ...claims, expires: 1.5 }, key)).rejects.toThrow(refused);
    await expect(signToken({ ...claims, expires: Number.NaN }, key)).rejects.toThrow(refused);
    await expect(signToken({ ...claims, id: "short" }, key)).rejects.toThrow(refused);
    await expect(signToken({ ...claims, gallery: "Not A Gallery" }, key)).rejects.toThrow(refused);
  });

  test("reads one spelling of a signature only, so a link has one address", async () => {
    const key = await importSecret(SECRET);
    const token = await signToken(claims, key);
    // A SHA-256 signature is 43 letters whose last carries two spare bits: three other letters
    // decode to the same bytes.
    const last = token.at(-1) as string;
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const twins = [1, 2, 3].map((n) => letters[letters.indexOf(last) + n] as string);
    expect(letters.indexOf(last) % 4).toBe(0);
    for (const twin of twins)
      // oxlint-disable-next-line no-await-in-loop -- one token at a time
      expect(await verifyToken(token.slice(0, -1) + twin, key)).toBeUndefined();
    // Its claims have one spelling too: these end in a letter with spare bits.
    const wire = JSON.stringify({ v: 1, i: claims.id, g: "samples", k: "c", d: 1 });
    expect(wire.length % 3).toBe(1);
    const body = toBase64Url(wire);
    const spare = letters[letters.indexOf(body.at(-1) as string) + 1] as string;
    expect(claimsIn(`${body}.x`)).toMatchObject({ gallery: "samples" });
    expect(claimsIn(`${body.slice(0, -1)}${spare}.x`)).toBeUndefined();
  });

  test("reads the claims of a whole token only, before any signature is checked", async () => {
    const key = await importSecret(SECRET);
    const token = await signToken(claims, key);
    expect(claimsIn(token)).toEqual(claims);
    const [body] = token.split(".") as [string];
    expect(claimsIn(body)).toBeUndefined();
    expect(claimsIn(`${token}.x`)).toBeUndefined();
    expect(claimsIn(`${body}.${"A".repeat(MAX_TOKEN_LENGTH)}`)).toBeUndefined();
  });

  test.each([
    ["not JSON", "nope"],
    ["not an object", "3"],
    ["null", "null"],
    ["another version", { v: 3 }],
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
    const body = toBase64Url(text);
    const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
    expect(await verifyToken(`${body}.${toBase64Url(new Uint8Array(sig))}`, key)).toBeUndefined();
  });

  test("carries a share's parent and a view-only right", async () => {
    const key = await importSecret(SECRET);
    const share = shareOf();
    expect(await verifyToken(await signToken(share, key), key)).toEqual(share);
  });

  test("refuses a token too long to be one, or with a part that isn't base64url", async () => {
    const key = await importSecret(SECRET);
    expect(await verifyToken(`${"a".repeat(600)}.ab`, key)).toBeUndefined();
    expect(await verifyToken("ab.+", key)).toBeUndefined();
    expect(await verifyToken("+.ab", key)).toBeUndefined();
  });

  test("refuses a short secret", async () => {
    await expect(importSecret("short")).rejects.toThrow(/at least/);
  });

  test("decodes only base64url", () => {
    // A key no reader looks at, whose bytes need both of base64url's own two characters.
    const wire = { v: 1, i: claims.id, g: "sample", k: "c", d: 1, x: "???>>>~~~\u00ff\u00fb" };
    const body = toBase64Url(JSON.stringify(wire));
    expect(body).toMatch(/-/);
    expect(body).toMatch(/_/);
    expect(claimsIn(`${body}.x`)).toMatchObject({ id: claims.id });
    // The same bytes in plain base64 are refused.
    const plain = body.replaceAll("-", "+").replaceAll("_", "/");
    expect(claimsIn(`${plain}.x`)).toBeUndefined();
    // Allowed letters, but no bytes encode to one letter.
    expect(claimsIn("a.x")).toBeUndefined();
  });

  test("carries what a client link may share, and a share link shares nothing", async () => {
    const key = await importSecret(SECRET);
    const asked: Claims = { ...claims, shareOne: true, shareSets: false };
    const back = await verifyToken(await signToken(asked, key), key);
    expect(back).toEqual(asked);
    expect(sharing(back as Claims)).toEqual({ one: true, sets: false });
    expect(sharing(shareOf())).toEqual({ one: false, sets: false });
  });

  test("makes every client link say what it may share, so none reads as a link sent before", async () => {
    const key = await importSecret(SECRET);
    const { shareOne: _, ...half } = claims;
    await expect(signToken(half, key)).rejects.toThrow(
      "a client link says whether its client may share single photos and collections",
    );
    const { shareOne: __, shareSets: ___, ...none } = claims;
    await expect(signToken(none, key)).rejects.toThrow(/may share/);
    // A version 2 client link that lost either mark is refused, never read as one sent before.
    const wire = { v: 2, i: claims.id, g: "sample", k: "c", d: 1, o: 1, m: 1 };
    expect(await verifyToken(await signedWire(key, wire), key)).toEqual(claims);
    const { o: _o, ...noOne } = wire;
    const { m: _m, ...noSets } = wire;
    const { o: _a, m: _b, ...bare } = wire;
    for (const lost of [noOne, noSets, bare])
      // oxlint-disable-next-line no-await-in-loop -- one token at a time
      expect(await verifyToken(await signedWire(key, lost), key)).toBeUndefined();
  });

  test("reads a client link sent before exactly as it was: its download, and every share", async () => {
    const key = await importSecret(SECRET);
    const old = { v: 1, i: claims.id, g: "sample", k: "c" };
    // A view-only link stays view-only, and shares single photos and collections as it always did.
    const viewOnly = await verifyToken(await signedWire(key, { ...old, d: 0 }), key);
    expect(viewOnly).toEqual({ id: claims.id, gallery: "sample", kind: "client", download: false });
    expect(sharing(viewOnly as Claims)).toEqual({ one: true, sets: true });
    const full = await verifyToken(await signedWire(key, { ...old, d: 1 }), key);
    expect(full).toMatchObject({ download: true });
    expect(sharing(full as Claims)).toEqual({ one: true, sets: true });
    // A link sent before never carried the marks: one that does isn't one of them.
    expect(
      await verifyToken(await signedWire(key, { ...old, d: 0, o: 0, m: 0 }), key),
    ).toBeUndefined();
    // A share link sent before still opens, and shares nothing.
    const share = { v: 1, i: newLinkId(), g: "sample", k: "s", d: 0, p: claims.id };
    expect(sharing((await verifyToken(await signedWire(key, share), key)) as Claims)).toEqual({
      one: false,
      sets: false,
    });
  });

  test("refuses sharing on a share link, or a sharing mark that isn't 0 or 1", async () => {
    const key = await importSecret(SECRET);
    const signed = (wire: Record<string, unknown>): Promise<string> => signedWire(key, wire);
    const base = { v: 2, i: claims.id, g: "sample", d: 0 };
    expect(await verifyToken(await signed({ ...base, k: "c", o: 2, m: 1 }), key)).toBeUndefined();
    expect(
      await verifyToken(await signed({ ...base, k: "s", p: newLinkId(), m: 1 }), key),
    ).toBeUndefined();
    expect(await verifyToken(await signed({ ...base, k: "c", o: 0, m: 1 }), key)).toEqual({
      ...claims,
      download: false,
      shareOne: false,
      shareSets: true,
    });
  });

  test("reads back the claims of a token the tool made, unchecked", async () => {
    const key = await importSecret(SECRET);
    expect(claimsIn(await signToken(claims, key))).toEqual(claims);
    expect(claimsIn("+.x")).toBeUndefined();
    expect(claimsIn(`${toBase64Url("{")}.x`)).toBeUndefined();
  });
});
