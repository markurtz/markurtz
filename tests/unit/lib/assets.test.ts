// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Art and photos kept in the repo.
import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { artImage, localPhoto, localPhotoFile, PLACEHOLDER_FILE } from "../../../src/lib/assets";

describe("artImage", { tags: ["sanity"] }, () => {
  test("art is its imported file, and missing art stops the build, naming the file", () => {
    expect(artImage("heroes", "home").format).toBe("svg");
    expect(() => artImage("heroes", "no-such-art")).toThrow(
      "No art at src/assets/art/heroes/no-such-art.svg",
    );
  });
});

describe("the art that ships", { tags: ["sanity"] }, () => {
  test.each([
    ["covers", "blog-2"],
    ["covers", "software-1"],
    ["edge", "clients-sign-in"],
  ] as const)("%s/%s, which no page shows, is not part of the build", (kind, name) => {
    expect(() => artImage(kind, name)).toThrow(`No art at src/assets/art/${kind}/${name}.svg`);
  });

  test("every subject a page shows still is", () => {
    for (const name of ["blog", "software", "speaking"])
      expect(artImage("covers", name)).toBeTruthy();
    for (const name of ["404", "link-expired"]) expect(artImage("edge", name)).toBeTruthy();
  });
});

describe("localPhoto and localPhotoFile", { tags: ["sanity"] }, () => {
  test("a site/ photo is its file in src/assets/photos, and any other key has none", () => {
    expect(localPhoto("site/avatar")?.width).toBeGreaterThan(0);
    expect(existsSync(localPhotoFile("site/avatar") ?? "")).toBe(true);
    expect(localPhoto("studio/antarctica/01")).toBeUndefined();
    expect(localPhotoFile("studio/antarctica/01")).toBeUndefined();
    expect(existsSync(PLACEHOLDER_FILE)).toBe(true);
  });
});
