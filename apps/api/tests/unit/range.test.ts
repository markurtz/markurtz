// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A film's byte range, read from the Range header as RFC 9110 says.
import { describe, expect, it } from "vitest";
import { byteRange } from "../../src/range";

describe("byteRange", { tags: ["sanity"] }, () => {
  it.each([
    [undefined, 10, undefined],
    ["", 10, undefined],
    ["bytes=-", 10, undefined],
    ["items=0-1", 10, undefined],
    ["bytes=0-1, 4-5", 10, undefined],
    ["bytes=5-2", 10, undefined],
    ["bytes=0-1", 10, { start: 0, end: 1 }],
    ["bytes=0-", 10, { start: 0, end: 9 }],
    ["bytes=0-9", 10, { start: 0, end: 9 }],
    ["bytes=4-99", 10, { start: 4, end: 9 }],
    [" bytes=9-9 ", 10, { start: 9, end: 9 }],
    ["bytes=-3", 10, { start: 7, end: 9 }],
    ["bytes=-30", 10, { start: 0, end: 9 }],
    ["bytes=10-", 10, null],
    ["bytes=20-30", 10, null],
    ["bytes=-0", 10, null],
    ["bytes=-5", 0, null],
    ["bytes=0-", 0, null],
  ])("%j in %d bytes is %j", (header, size, range) => {
    expect(byteRange(header, size)).toEqual(range);
  });
});
