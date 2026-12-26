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
  spaceOfProfile,
} from "../../../../src/sync/make/color.ts";
import { ADOBE_RGB, photo, PROPHOTO_RGB, profiled, scratch } from "../../../helpers/media.ts";

/** A file's profile name, from its bytes. */
const nameIn = async (file: string | Buffer): Promise<string | undefined> => {
  const { icc } = await sharp(file).metadata();
  return icc ? profileName(icc) : undefined;
};

/** A profile of one tag, its name, in ICC 2's form (`desc`) or ICC 4's (`mluc`). */
const named = (name: string, form: "desc" | "mluc" = "desc", space = "RGB "): Buffer => {
  const icc = Buffer.alloc(144 + 28 + name.length * 2);
  icc.write(space, 16, "latin1");
  icc.writeUInt32BE(1, 128);
  icc.write("desc", 132, "latin1");
  icc.writeUInt32BE(144, 136);
  icc.write(form, 144, "latin1");
  if (form === "desc") {
    icc.writeUInt32BE(name.length + 1, 152);
    icc.write(name, 156, "latin1");
  } else {
    icc.writeUInt32BE(1, 152);
    icc.writeUInt32BE(12, 156);
    icc.writeUInt32BE(name.length * 2, 164);
    icc.writeUInt32BE(28, 168);
    Buffer.from(name, "utf16le").swap16().copy(icc, 172);
  }
  return icc;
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

  test("a damaged profile has no name, and never stops the read", () => {
    expect(profileName(named("Adobe RGB (1998)"))).toBe("Adobe RGB (1998)");
    expect(profileName(named("Display P3", "mluc"))).toBe("Display P3");
    // The tag points past the end; the name runs past the end; the profile ends in its tag.
    const far = named("Display P3");
    far.writeUInt32BE(9_000, 136);
    expect(profileName(far)).toBeUndefined();
    const long = named("Display P3");
    long.writeUInt32BE(9_000, 152);
    expect(profileName(long)).toBeUndefined();
    expect(profileName(named("Display P3").subarray(0, 150))).toBeUndefined();
    expect(profileName(named("Display P3").subarray(0, 154))).toBeUndefined();
    for (const [at, value] of [
      // No record; a name that runs past the end; one that starts past it.
      [152, 0],
      [164, 9_000],
      [168, 9_000],
    ] as const) {
      const bad = named("Display P3", "mluc");
      bad.writeUInt32BE(value, at);
      expect(profileName(bad)).toBeUndefined();
    }
    expect(profileName(named("Display P3", "mluc").subarray(0, 166))).toBeUndefined();
    expect(profileName(named("Display P3", "mluc").subarray(0, 170))).toBeUndefined();
    // An odd length loses its half letter, and the noughts after a name go.
    const odd = named("Display P3", "mluc");
    odd.writeUInt32BE(19, 164);
    expect(profileName(odd)).toBe("Display P");
    expect(profileName(named("Display P3\0\0", "mluc"))).toBe("Display P3");
    expect(profileName(named("\0", "mluc"))).toBeUndefined();
  });

  test("a grey profile is never a wide one", () => {
    expect(spaceOfProfile(named("Gray Gamma 2.2", "desc", "GRAY"))).toBe("srgb");
    expect(spaceOfProfile(named("Gray Gamma 2.2"))).toBe("wide");
    expect(spaceOfProfile(named("sRGB", "desc", "GRAY"))).toBe("srgb");
    expect(spaceOfProfile(Buffer.alloc(8))).toBe("none");
    expect(spaceOfProfile(undefined)).toBe("none");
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
