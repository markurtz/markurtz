// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A picture's color: the profile it was exported in, read from the file, and what the site's
 * copies are made in. sRGB and Display P3 stay as they are; any wider or other profile (Adobe
 * RGB, ProPhoto) is turned into Display P3 for the site, and anything that leaves the site (a
 * link preview, a download) is sRGB. A picture with no profile counts as sRGB.
 *
 * @module
 */

import sharp, { type Sharp } from "sharp";

/** A picture's profile, as the site treats it. */
export type Space = "srgb" | "p3" | "wide" | "none";

/** A picture's color: its profile's name, as the file gives it, and how many bits a channel. */
export interface Color {
  readonly space: Space;
  /** The profile's own name, such as "Adobe RGB (1998)"; none for a file with no profile. */
  readonly profile?: string;
  readonly bits: 8 | 16;
}

/** A whole 32-bit number at a place in a profile, or nothing when the profile ends before it. */
const u32 = (icc: Buffer, at: number): number | undefined =>
  at >= 0 && at + 4 <= icc.length ? icc.readUInt32BE(at) : undefined;

/**
 * An ICC profile's `desc` tag, in either form: ICC 2's ASCII or ICC 4's Unicode. A profile that
 * is cut short, or whose tag points outside it, has no name.
 */
export const profileName = (icc: Buffer): string | undefined => {
  const count = u32(icc, 128) ?? 0;
  for (let i = 0; i < count; i += 1) {
    const at = 132 + i * 12;
    if (at + 12 > icc.length) return undefined;
    if (icc.toString("latin1", at, at + 4) !== "desc") continue;
    const start = icc.readUInt32BE(at + 4);
    if (start + 8 > icc.length) return undefined;
    const type = icc.toString("latin1", start, start + 4);
    const named = (from: number, length: number | undefined): Buffer | undefined =>
      length === undefined || from + length > icc.length
        ? undefined
        : icc.subarray(from, from + length);
    if (type === "desc") {
      const text = named(start + 12, u32(icc, start + 8));
      return text?.toString("latin1").replace(/\0+$/, "") || undefined;
    }
    if (type === "mluc") {
      // Its first record: the name's length in bytes and where it starts, two bytes a letter.
      if (!u32(icc, start + 8)) return undefined;
      const length = u32(icc, start + 20);
      const offset = u32(icc, start + 24);
      const text = offset === undefined ? undefined : named(start + offset, length);
      if (!text) return undefined;
      const whole = Buffer.from(text.subarray(0, text.length - (text.length % 2)));
      return whole.swap16().toString("utf16le").replace(/\0+$/, "") || undefined;
    }
    return undefined;
  }
  return undefined;
};

/** Whether a profile is a grey one: its copies come out sRGB, so it is never a wide one. */
const isGray = (icc: Buffer): boolean =>
  icc.length >= 20 && icc.toString("latin1", 16, 20) === "GRAY";

/** How the site treats a profile, by its name: sRGB and Display P3 by name, any other as wide. */
export const spaceOf = (profile: string | undefined): Space => {
  if (profile === undefined) return "none";
  if (/srgb/i.test(profile)) return "srgb";
  if (/\bp3\b|sP3C/i.test(profile)) return "p3";
  return "wide";
};

/**
 * How the site treats a file's profile: by its name, but a named grey profile is never a wide
 * one, as its picture's copies come out the way an sRGB picture's do.
 */
export const spaceOfProfile = (icc: Buffer | undefined): Space => {
  const space = spaceOf(icc ? profileName(icc) : undefined);
  return space === "wide" && icc && isGray(icc) ? "srgb" : space;
};

/** A picture's color, from its file. */
export const colorOf = async (file: string): Promise<Color> => {
  const m = await sharp(file).metadata();
  const profile = m.icc ? profileName(m.icc) : undefined;
  return {
    space: spaceOfProfile(m.icc),
    ...(profile === undefined ? {} : { profile }),
    bits: m.depth === "ushort" ? 16 : 8,
  };
};

/**
 * Sets how sharp writes a site copy's color: a wide profile becomes Display P3, any other stays
 * as it is (sRGB, Display P3, or none, which browsers show as sRGB).
 */
export const siteColor = (image: Sharp, space: Space): Sharp =>
  space === "wide" ? image.withIccProfile("p3") : image.keepIccProfile();

/** Sets how sharp writes a copy that leaves the site, a preview or a download: sRGB. */
export const leavingColor = (image: Sharp): Sharp => image.withIccProfile("srgb");
