// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Where each photo and film file sits on the media host (media plan N-027, N-029): one folder per
 * photo, inside its section and album, named by its key (`studio/antarctica/01`). Every file name
 * carries the version, the first 8 hex characters of the source file's sha256, so a replaced
 * photo gets a new address and the one-year immutable cache stays correct.
 *
 * The site reads these names and the upload helper (.config/mise/tasks/web/lib/media.ts) writes
 * them, so this module imports nothing and runs under plain Node.
 *
 * @module
 */

/** The sections a media key may sit under. */
export const MEDIA_SECTIONS = ["site", "studio", "workshop", "professional", "blog"] as const;

/** A media key: a folder under a section, such as `studio/antarctica/01` or `site/avatar`. */
export const MEDIA_KEY = new RegExp(`^(${MEDIA_SECTIONS.join("|")})(/[a-z0-9][a-z0-9-]*)+$`);

/** A version: the first 8 hex characters of the source file's sha256. */
export const MEDIA_VERSION = /^[0-9a-f]{8}$/;

/** The most bytes a photo's blurred preview may take (media N-035, media N-101). */
export const PREVIEW_MAX_BYTES = 600;

/** One width of a photo, as WebP. */
export const imageFile = (key: string, version: string, width: number): string =>
  `${key}/${width}-${version}.webp`;

/** A film. */
export const filmFile = (key: string, version: string): string => `${key}/video-${version}.mp4`;

/** A film's poster. */
export const posterFile = (key: string, version: string): string => `${key}/poster-${version}.jpg`;

/** A media key as one path segment, for the link-preview file name (`studio-antarctica-01`). */
export const flatKey = (key: string): string => key.replaceAll("/", "-");

/**
 * The version in a media-host file's name (media plan N-029). Every uploaded entry has one; a
 * real entry without one must be a photo kept in the repo.
 */
export const versionOf = (m: {
  readonly key: string;
  readonly version?: string | undefined;
}): string => {
  if (!m.version)
    throw new Error(
      `${m.key} in content/media.yaml has no version: upload it with web:setup --media`,
    );
  return m.version;
};
