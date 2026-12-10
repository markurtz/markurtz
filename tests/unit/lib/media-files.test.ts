// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Media addresses (media plan N-027, N-029, check N-100): one folder per photo under its
// section, and a version in every file name.
import { describe, expect, test } from "vitest";
import { content } from "../../../src/lib/content";
import {
  MEDIA_KEY,
  filmFile,
  flatKey,
  imageFile,
  posterFile,
  versionOf,
} from "../../../src/lib/media-files";

describe("media addresses (media N-100)", { tags: ["sanity"] }, () => {
  test("a photo, a film and its poster sit in the key's folder, named by version", () => {
    expect(imageFile("studio/antarctica/01", "3fa9c2e1", 1600)).toBe(
      "studio/antarctica/01/1600-3fa9c2e1.webp",
    );
    expect(filmFile("studio/antarctica/film", "3fa9c2e1")).toBe(
      "studio/antarctica/film/video-3fa9c2e1.mp4",
    );
    expect(posterFile("studio/antarctica/film", "3fa9c2e1")).toBe(
      "studio/antarctica/film/poster-3fa9c2e1.jpg",
    );
    expect(flatKey("studio/antarctica/01")).toBe("studio-antarctica-01");
  });

  test("every key in media.yaml sits under a section folder", () => {
    const keys = [...content.media.images, ...content.media.films].map((m) => m.key);
    expect(keys.filter((k) => !MEDIA_KEY.test(k))).toEqual([]);
    expect(MEDIA_KEY.test("antarctica-1")).toBe(false);
    expect(MEDIA_KEY.test("studio/Antarctica/01")).toBe(false);
  });

  test("a real file on the media host needs its version", () => {
    expect(versionOf({ key: "studio/x/01", version: "3fa9c2e1" })).toBe("3fa9c2e1");
    expect(() => versionOf({ key: "studio/x/01" })).toThrow(/studio\/x\/01.*no version/);
  });
});
