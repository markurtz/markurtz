// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Format fixes in fields, and files sync can't take.
import { describe, expect, test } from "vitest";
import type { FileInfo } from "../../../src/meta/facts.ts";
import { formatFixes, formatProblem } from "../../../src/meta/format.ts";

const info = (file: string, kind: FileInfo["kind"], more: Partial<FileInfo> = {}): FileInfo => ({
  file,
  kind,
  present: new Set(),
  tree: [],
  ...more,
});

describe("format", { tags: ["sanity"] }, () => {
  test("fixes a bad orientation, an sRGB file's color space and a PDF's author", () => {
    expect(
      formatFixes(info("/a.jpg", "image", { orientation: 0, profile: "sRGB IEC61966-2.1" }), "M"),
    ).toEqual([
      { field: "orientation", from: "0", to: "1", arg: "-IFD0:Orientation#=1" },
      { field: "color space", from: "", to: "sRGB", arg: "-ExifIFD:ColorSpace#=1" },
    ]);
    expect(
      formatFixes(info("/a.jpg", "image", { orientation: 6, profile: "sRGB", colorSpace: 1 }), "M"),
    ).toEqual([]);
    expect(
      formatFixes(info("/a.jpg", "image", { profile: "Display P3", colorSpace: 65535 }), "M"),
    ).toEqual([]);
    expect(
      formatFixes(info("/a.jpg", "image", { profile: "sRGB", colorSpace: 65535 }), "M")[0]?.from,
    ).toBe("65535");
    expect(formatFixes(info("/a.pdf", "pdf"), "Mark")).toEqual([
      { field: "author", from: "", to: "Mark", arg: "-PDF:Author=Mark" },
    ]);
    expect(formatFixes(info("/a.pdf", "pdf", { author: "Ana" }), "Mark")).toEqual([]);
  });

  test("names a wrong extension and a RAW with no export", () => {
    expect(formatProblem(info("/a.jpg", "image", { type: "HEIC", typeExt: "HEIC" }), true)).toBe(
      "is really HEIC: rename it to .heic",
    );
    expect(formatProblem(info("/a.jpeg", "image", { typeExt: "JPG" }), true)).toBeUndefined();
    expect(formatProblem(info("/a.CR3", "raw", { typeExt: "CRX" }), true)).toBeUndefined();
    expect(formatProblem(info("/a.CR3", "raw"), false)).toMatch(/export it from Lightroom/);
    expect(formatProblem(info("/a.jpg", "image", { typeExt: "png" }), true)).toBe(
      "is really png: rename it to .png",
    );
  });
});
