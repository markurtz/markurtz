// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * A film request's byte range, read as RFC 9110 says. Read here rather than handed to R2, which
 * answers a range it can't serve with the whole file and no word of it.
 *
 * @module
 */

/** The bytes to send, first and last, both counted from 0 and both inside the file. */
export interface ByteRange {
  readonly start: number;
  readonly end: number;
}

/**
 * The range a Range header asks for in a file of `size` bytes.
 *
 * @returns the range; undefined to send the whole file, for no header or one this reads as none
 *   (another unit, several ranges, a malformed one or a last byte before the first); null when
 *   the range can't be served from this file (it starts past the end, asks for the last 0 bytes,
 *   or the file is empty), which is a 416.
 */
export const byteRange = (
  header: string | undefined,
  size: number,
): ByteRange | null | undefined => {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "");
  if (!m || (m[1] === "" && m[2] === "")) return undefined;
  if (m[1] === "") {
    const suffix = Number(m[2]);
    if (suffix === 0 || size === 0) return null;
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(m[1]);
  const last = m[2] === "" ? undefined : Number(m[2]);
  if (last !== undefined && last < start) return undefined;
  if (start >= size) return null;
  return { start, end: Math.min(last ?? size - 1, size - 1) };
};
