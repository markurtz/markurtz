// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * YouTube thumbnails. Most of the videos are other people's, so the site never keeps a copy: a
 * `yt-<video id>` key in an image slot loads YouTube's own thumbnail from i.ytimg.com, which the
 * Content Security Policy allows.
 *
 * @module
 */

/** A thumbnail key: `yt-` and an 11-character video id. */
const KEY = /^yt-([\w-]{11})$/;

/** The size of YouTube's `hqdefault.jpg`: 4:3, which the 16:9 video frame crops. */
export const YT_THUMB_SIZE = { width: 480, height: 360 } as const;

/**
 * The thumbnail's address for a `yt-` key.
 *
 * @param key An image key.
 * @returns The i.ytimg.com address, or undefined when the key is not a `yt-` key.
 */
export const ytThumb = (key: string): string | undefined => {
  const id = KEY.exec(key)?.[1];
  return id === undefined ? undefined : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
};
