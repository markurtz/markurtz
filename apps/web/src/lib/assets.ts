// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The images in src/assets: page art, the header's mark, the placeholder and local photos.
 * Each is imported, so it gets a hashed name and a missing file fails the build.
 *
 * @module
 */

import type { ImageMetadata } from "astro";
import mark from "@markurtz/icons/mark.svg";

/** An imported image module. */
type ImageModule = { readonly default: ImageMetadata };

/** The kinds of page art: card covers, page heroes and edge pictures. */
export type ArtKind = "covers" | "heroes" | "edge";

/**
 * The art pages show. The numbered cover variants (`blog-2.svg`) and the client sign-in drawing stay
 * in the repo as drawn, but no page shows them (a numbered cover shows its subject's still), so
 * they are left out of the build.
 */
const ART = import.meta.glob<ImageModule>(
  [
    "../assets/art/{covers,heroes,edge}/*.svg",
    "!../assets/art/covers/*-[0-9].svg",
    "!../assets/art/edge/clients-sign-in.svg",
  ],
  { eager: true },
);

const PHOTOS = import.meta.glob<ImageModule>("../assets/photos/*.{webp,jpg,png}", {
  eager: true,
});

/** Where the image files live, from the repo root, for reading them at build. */
export const ASSETS_DIR = "src/assets";

/** The monogram in the header. */
export const MARK_IMAGE: ImageMetadata = mark;

/**
 * One piece of page art.
 *
 * @param kind Its folder.
 * @param subject Its file name without `.svg`.
 * @returns The imported file.
 * @throws When there is no such file, so a broken reference fails the build.
 */
export const artImage = (kind: ArtKind, subject: string): ImageMetadata => {
  const found = ART[`../assets/art/${kind}/${subject}.svg`];
  if (!found) throw new Error(`No art at src/assets/art/${kind}/${subject}.svg`);
  return found.default;
};

/** The file name of a photo kept in src/assets/photos, by key: `photos/avatar.webp` is `site/avatar`. */
const photoFile = (key: string): string | undefined =>
  Object.keys(PHOTOS).find((p) => `site/${p.replace(/^.*\/|\.\w+$/g, "")}` === key);

/**
 * A photo kept in this repo (`site/<name>` is src/assets/photos/<name>.webp), rather than on the
 * media host.
 *
 * @param key The photo's key, such as `site/avatar`.
 * @returns The imported file, or undefined when the photo lives on the media host.
 */
export const localPhoto = (key: string): ImageMetadata | undefined => {
  const file = photoFile(key);
  return file ? PHOTOS[file]?.default : undefined;
};

/** A local photo's file, from the repo root, for reading it at build. */
export const localPhotoFile = (key: string): string | undefined => {
  const file = photoFile(key);
  return file ? `${ASSETS_DIR}/photos/${file.replace(/^.*\//, "")}` : undefined;
};

const LOGOS = import.meta.glob<ImageModule>("../assets/logos/*.svg", { eager: true });

/** A project's logo: its shape in one ink, and its own colors when it has more than one. */
export interface Logo {
  /** The shape, drawn in currentColor: how every logo rests. */
  readonly ink: ImageMetadata;
  /** The logo in its own colors, shown on hover; a one-color logo has none and turns teal. */
  readonly color?: ImageMetadata | undefined;
  /**
   * Whether `color` holds only the logo's colored parts, drawn over the shape, which stays in the
   * text color: a logo whose other part is white, so it still shows on a light page.
   */
  readonly accent?: boolean;
}

/**
 * A project's logo, by the name its record gives.
 *
 * A logo's files are `<name>-ink.svg`, plus `<name>-color.svg` (the whole logo in its colors) or
 * `<name>-accent.svg` (only its colored parts, laid over the ink).
 *
 * @param name The `logo` field: its files' name, or `none`.
 * @returns The files, or undefined for `none`.
 * @throws When the record names a logo with no file, so a missing one fails the build.
 */
export const logoImage = (name: string): Logo | undefined => {
  if (name === "none") return undefined;
  const find = (kind: string) =>
    Object.entries(LOGOS).find(([p]) => p.endsWith(`/${name}-${kind}.svg`))?.[1].default;
  const ink = find("ink");
  if (!ink) throw new Error(`No logo at src/assets/logos/${name}-ink.svg`);
  const accent = find("accent");
  return accent ? { ink, color: accent, accent: true } : { ink, color: find("color") };
};

/**
 * A piece of software's logo, by its folder's name: `src/assets/logos/<id>-ink.svg` and its other
 * files, or `none` when it has none.
 */
export const logoOf = (id: string): string =>
  Object.keys(LOGOS).some((p) => p.endsWith(`/${id}-ink.svg`)) ? id : "none";

/** A number to two decimals, for SVG attributes. */
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** The side of the square every logo is placed in; a logo's own size is 100 of it. */
export const LOGO_BOX = 130;

/**
 * Where a logo sits in its square, so every logo looks the same size: each takes the same area
 * (the square root of width times height is 100), its longest side at most 130, centered.
 *
 * @param m The logo file's size.
 * @returns Its place in a {@link LOGO_BOX} square.
 */
export const logoFit = (m: {
  width: number;
  height: number;
}): { x: number; y: number; width: number; height: number } => {
  const r = Math.sqrt(m.width / m.height);
  const k = Math.min(1, LOGO_BOX / (100 * Math.max(r, 1 / r)));
  const width = 100 * r * k;
  const height = (100 / r) * k;
  return {
    x: round2((LOGO_BOX - width) / 2),
    y: round2((LOGO_BOX - height) / 2),
    width: round2(width),
    height: round2(height),
  };
};
