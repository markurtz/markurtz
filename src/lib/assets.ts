// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The images in src/assets (N-070): page art, the header's mark, the placeholder and local photos.
 * Each is imported, so it gets a hashed name and a missing file fails the build.
 *
 * @module
 */

import type { ImageMetadata } from "astro";
import placeholder from "../assets/placeholder.svg";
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

/** The placeholder every photo and film shows until its file is uploaded. */
export const PLACEHOLDER_IMAGE: ImageMetadata = placeholder;

/** The placeholder's file, from the repo root. */
export const PLACEHOLDER_FILE = `${ASSETS_DIR}/placeholder.svg`;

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
 * @param key The photo's key in content/media.yaml.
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
