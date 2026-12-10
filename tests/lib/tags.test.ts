// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// An album's tags come from its photos (photo tags plan N-020, check N-093).
import { describe, expect, test } from "vitest";
import { content, type Media, type Work } from "../../src/lib/content";
import { albumTags } from "../../src/lib/studio";

const photo = (key: string, tags?: Media["images"][number]["tags"]): Media["images"][number] => ({
  key,
  width: 10,
  height: 10,
  widths: [10],
  version: "00000000",
  alt: key,
  licence: "CC BY-NC 4.0",
  ...(tags ? { tags } : {}),
});

describe("album tags (N-093)", () => {
  test("an album's tag set is exactly the tags its photos and film use", () => {
    const media: Media = {
      images: [
        photo("studio/a/01", { subject: ["penguin", "glacier"], people: ["Mark Kurtz"] }),
        photo("studio/a/02", { subject: ["penguin"], theme: ["wildlife"] }),
        photo("studio/a/03"),
        // Not in the album, so its tags are not either.
        photo("studio/b/01", { subject: ["aurora"] }),
      ],
      films: [{ key: "studio/a/film", width: 10, height: 10, tags: { theme: ["expedition"] } }],
    };
    const album = {
      ...(content.studio[0] as Work),
      photos: ["studio/a/01", "studio/a/02", "studio/a/03"],
      film: { key: "studio/a/film", dur: "0:12" },
    };
    expect(albumTags(album, media)).toEqual({
      subject: ["glacier", "penguin"],
      people: ["Mark Kurtz"],
      theme: ["expedition", "wildlife"],
    });
  });

  test("an album with no tagged photos has empty groups", () => {
    const album = { ...(content.studio[0] as Work), photos: [], film: undefined };
    expect(albumTags(album, content.media)).toEqual({ subject: [], people: [], theme: [] });
  });
});
