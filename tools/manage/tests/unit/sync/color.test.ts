// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A picture's color profile, read from the file, and what the site's copies and the copies that
// leave it are made in.
import sharp from "sharp";
import { describe, expect, test } from "vitest";
import {
  colorOf,
  leavingColor,
  profileName,
  siteColor,
  spaceOf,
} from "../../../src/sync/make/color.ts";
import { ADOBE_RGB, photo, PROPHOTO_RGB, profiled, scratch } from "../../helpers/media.ts";

/** A file's profile name, from its bytes. */
const nameIn = async (file: string | Buffer): Promise<string | undefined> => {
  const { icc } = await sharp(file).metadata();
  return icc ? profileName(icc) : undefined;
};

describe("a picture's color", { tags: ["sanity"] }, () => {
  test("its profile by name: sRGB and Display P3 stay, others are wide, none is none", async () => {
    const d = scratch();
    expect(await colorOf(await profiled(d, "s.jpg", "srgb"))).toEqual({
      space: "srgb",
      profile: "sRGB",
      bits: 8,
    });
    expect(await colorOf(await profiled(d, "p.jpg", "p3"))).toMatchObject({ space: "p3" });
    expect(await colorOf(await profiled(d, "a.jpg", ADOBE_RGB))).toEqual({
      space: "wide",
      profile: "Adobe RGB (1998)",
      bits: 8,
    });
    expect(await colorOf(await profiled(d, "r.jpg", PROPHOTO_RGB))).toMatchObject({
      space: "wide",
      profile: "ProPhoto RGB",
    });
    expect(await colorOf(await profiled(d, "a.tif", ADOBE_RGB))).toMatchObject({ bits: 16 });
    expect(await colorOf(await photo(d, "none.jpg"))).toEqual({ space: "none", bits: 8 });
    expect(["Display P3", "HDR P3", "sP3C", "sRGB IEC61966-2.1", undefined].map(spaceOf)).toEqual([
      "p3",
      "p3",
      "p3",
      "srgb",
      "none",
    ]);
  });

  test("a profile with no name, or a broken one, has none", () => {
    expect(profileName(Buffer.alloc(64))).toBeUndefined();
    const header = Buffer.alloc(132);
    expect(profileName(header)).toBeUndefined();
    // One tag, not desc; then a desc of a type it doesn't know; then a table cut short.
    const one = Buffer.alloc(160);
    one.writeUInt32BE(1, 128);
    one.write("wtpt", 132, "latin1");
    expect(profileName(one)).toBeUndefined();
    one.write("desc", 132, "latin1");
    one.writeUInt32BE(144, 136);
    one.write("text", 144, "latin1");
    expect(profileName(one)).toBeUndefined();
    const cut = Buffer.alloc(136);
    cut.writeUInt32BE(2, 128);
    expect(profileName(cut)).toBeUndefined();
    // A desc tag with an empty name.
    one.write("desc", 144, "latin1");
    expect(profileName(one)).toBeUndefined();
  });

  test("site copies turn a wide profile into Display P3 and keep any other; leaving ones are sRGB", async () => {
    const d = scratch();
    const adobe = await profiled(d, "a.jpg", ADOBE_RGB);
    const p3 = await profiled(d, "p.jpg", "p3");
    const site = async (file: string, wide: boolean) =>
      nameIn(
        await siteColor(sharp(file), wide ? "wide" : "srgb")
          .jpeg()
          .toBuffer(),
      );
    expect(await site(adobe, true)).toMatch(/P3|sP3C/);
    expect(await site(p3, false)).toBe(await nameIn(p3));
    expect(await nameIn(await leavingColor(sharp(adobe)).jpeg().toBuffer())).toBe("sRGB");
    // The red the file holds stays red: turned, not just retagged.
    const { data } = await leavingColor(sharp(adobe)).raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeGreaterThan(200);
  });
});
