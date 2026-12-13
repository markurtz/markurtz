// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The images in src/assets: page art, the header's mark, the placeholder and local photos.
 * Each is imported, so it gets a hashed name and a missing file fails the build.
 *
 * @module
 */

import type { ImageMetadata } from "astro";
import mark from "../assets/mark/mark.svg";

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
 * @param key The photo's key in src/content/media.yaml.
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

const LOGOS = import.meta.glob<ImageModule>("../assets/logos/*.{svg,png}", { eager: true });

/** A project's logo, for light and dark backgrounds. */
export interface Logo {
  readonly light: ImageMetadata;
  /** The version for dark backgrounds, when the project has one; otherwise the light one inverts. */
  readonly dark?: ImageMetadata | undefined;
}

/**
 * A project's logo, by the name its record gives.
 *
 * @param name The `logo` field: its files' name, or `none`.
 * @returns The files, or undefined for `none`.
 * @throws When the record names a logo with no file, so a missing one fails the build.
 */
export const logoImage = (name: string): Logo | undefined => {
  if (name === "none") return undefined;
  const find = (mode: string) =>
    Object.entries(LOGOS).find(([p]) => p.replace(/^.*\/|\.\w+$/g, "") === `${name}-${mode}`)?.[1]
      .default;
  const light = find("light");
  if (!light) throw new Error(`No logo at src/assets/logos/${name}-light.svg or .png`);
  return { light, dark: find("dark") };
};
