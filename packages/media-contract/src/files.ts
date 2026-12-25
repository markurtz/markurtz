// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Where each photo and film file sits on the media host: one folder per
 * photo, inside its section and album, named by its key (`studio/albums/antarctica/01`). Every file name
 * carries the version, 8 hex characters from the source file's sha256 and the way the file was
 * made, so a replaced or remade photo gets a new address and the one-year immutable cache stays
 * correct.
 *
 * The site reads these names and the media tools write them, so this module imports nothing and runs under plain Node.
 *
 * @module
 */

/** The sections a media key may sit under. */
export const MEDIA_SECTIONS = ["home", "site", "studio", "lab", "professional", "blog"] as const;

/**
 * A media key: a folder under a section, such as `studio/albums/antarctica/01`,
 * `lab/projects/coffee-table/01`, one of Home's own (`home/01`) or a placeholder (`site/coming-soon`).
 */
export const MEDIA_KEY = new RegExp(`^(${MEDIA_SECTIONS.join("|")})(/[a-z0-9][a-z0-9-]*)+$`);

/** A version: 8 hex characters from the source file's sha256 and the way the file was made. */
export const MEDIA_VERSION = /^[0-9a-f]{8}$/;

/** The most bytes a photo's blurred preview may take. */
export const PREVIEW_MAX_BYTES = 600;

/** One width of a photo, as WebP. */
export const imageFile = (key: string, version: string, width: number): string =>
  `${key}/${width}-${version}.webp`;

/**
 * One width of an HDR photo's HDR copy: a JPEG with an ISO 21496-1 gain map, beside the WebP of
 * the same width and version, which screens that can't show HDR get.
 */
export const hdrFile = (key: string, version: string, width: number): string =>
  `${key}/${width}-${version}-hdr.jpg`;

/** The film copies there can be, by their short side in pixels: 1080p, and 4K for a film that big. */
export const FILM_COPIES = [1080, 2160] as const;

/** One copy of a film, by its short side in pixels (`video-1080p-3fa9c2e1.mp4`). */
export const filmFile = (key: string, version: string, copy: number): string =>
  `${key}/video-${copy}p-${version}.mp4`;

/** A film's poster. */
export const posterFile = (key: string, version: string): string => `${key}/poster-${version}.jpg`;

/**
 * A download's name as it sits on the host: lower case, with anything but letters, digits, dots
 * and hyphens turned into hyphens (`Bench Plans.PDF` is `bench-plans.pdf`), and none left at
 * either end.
 */
export const downloadName = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9.-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/-\./g, ".")
    .replace(/^[-.]+|[-.]+$/g, "") || "file";

/**
 * A PDF or other download, under its version so a new edition gets a new address, keeping its own
 * name so it saves as itself: `lab/projects/bench/03/3fa9c2e1/bench-plans.pdf`.
 */
export const downloadFile = (key: string, version: string, name: string): string =>
  `${key}/${version}/${downloadName(name)}`;

/** A media key as one path segment, for the link-preview file name (`studio-antarctica-01`). */
export const flatKey = (key: string): string => key.replaceAll("/", "-");

/**
 * The version in a media-host file's name. Every uploaded entry has one; a
 * real entry without one was never sent there.
 */
export const versionOf = (m: {
  readonly key: string;
  readonly version?: string | undefined;
}): string => {
  if (!m.version) throw new Error(`${m.key} has no version, so it isn't on the media host`);
  return m.version;
};

/** The site's owner: who a file is by when it names no creator, and whose photos link to About. */
export const OWNER = "Mark Kurtz";
