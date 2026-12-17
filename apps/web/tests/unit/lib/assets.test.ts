// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Art and photos kept in the repo.
import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  artImage,
  localPhoto,
  localPhotoFile,
  LOGO_BOX,
  logoFit,
  logoImage,
} from "../../../src/lib/assets";

describe("artImage", { tags: ["sanity"] }, () => {
  test("art is its imported file, and missing art stops the build, naming the file", () => {
    expect(artImage("heroes", "home").format).toBe("svg");
    expect(() => artImage("heroes", "no-such-art")).toThrow(
      "No art at src/assets/art/heroes/no-such-art.svg",
    );
  });
});

describe("logoImage", { tags: ["sanity"] }, () => {
  test("a logo is its ink file and its color or accent one if it has colors; none is none; a missing one stops the build", () => {
    expect(logoImage("none")).toBeUndefined();
    const both = logoImage("speculators");
    expect([both?.ink.format, both?.color?.format]).toEqual(["svg", "svg"]);
    expect(logoImage("sparseml")?.color).toBeUndefined();
    // An accent file holds only the colored parts, laid over the ink.
    const accent = logoImage("guidellm");
    expect([accent?.color?.format, accent?.accent]).toEqual(["svg", true]);
    expect(both?.accent).toBeUndefined();
    expect(() => logoImage("no-such-logo")).toThrow(
      "No logo at src/assets/logos/no-such-logo-ink.svg",
    );
  });
});

describe("logoFit", { tags: ["sanity"] }, () => {
  test("every logo takes the same area, centered in its square", () => {
    expect(logoFit({ width: 10, height: 10 })).toEqual({ x: 15, y: 15, width: 100, height: 100 });
    const tall = logoFit({ width: 66, height: 86 });
    expect(Math.sqrt(tall.width * tall.height)).toBeCloseTo(100, 0);
    expect(tall.x + tall.width / 2).toBeCloseTo(LOGO_BOX / 2, 1);
  });

  test("a long logo is capped at the square's side", () => {
    expect(logoFit({ width: 400, height: 100 })).toEqual({
      x: 0,
      y: 48.75,
      width: 130,
      height: 32.5,
    });
    expect(logoFit({ width: 100, height: 400 }).height).toBe(130);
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
    expect(localPhoto("studio/albums/antarctica/01")).toBeUndefined();
    expect(localPhotoFile("studio/albums/antarctica/01")).toBeUndefined();
  });
});
