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

/** An ICC profile's `desc` tag, in either form: ICC 2's ASCII or ICC 4's Unicode. */
export const profileName = (icc: Buffer): string | undefined => {
  if (icc.length < 132) return undefined;
  const count = icc.readUInt32BE(128);
  for (let i = 0; i < count; i += 1) {
    const at = 132 + i * 12;
    if (at + 12 > icc.length) return undefined;
    if (icc.toString("latin1", at, at + 4) !== "desc") continue;
    const start = icc.readUInt32BE(at + 4);
    const type = icc.toString("latin1", start, start + 4);
    if (type === "desc") {
      const length = icc.readUInt32BE(start + 8);
      return (
        icc.toString("latin1", start + 12, start + 12 + length).replace(/\0+$/, "") || undefined
      );
    }
    if (type === "mluc") {
      const length = icc.readUInt32BE(start + 20);
      const offset = icc.readUInt32BE(start + 24);
      const bytes = Buffer.from(icc.subarray(start + offset, start + offset + length));
      return bytes.swap16().toString("utf16le") || undefined;
    }
    return undefined;
  }
  return undefined;
};

/** How the site treats a profile, by its name: sRGB and Display P3 by name, any other as wide. */
export const spaceOf = (profile: string | undefined): Space => {
  if (profile === undefined) return "none";
  if (/srgb/i.test(profile)) return "srgb";
  if (/\bp3\b|sP3C/i.test(profile)) return "p3";
  return "wide";
};

/** A picture's color, from its file. */
export const colorOf = async (file: string): Promise<Color> => {
  const m = await sharp(file).metadata();
  const profile = m.icc ? profileName(m.icc) : undefined;
  return {
    space: spaceOf(profile),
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
