// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Where the page finds a file's thumbnail, a film, and a cloud copy's thumbnail.
import { describe, expect, test } from "vitest";
import { cloudThumbUrl, filmUrl, thumbUrl } from "../../../src/page/api.ts";

describe("addresses", { tags: ["smoke"] }, () => {
  test("carry the file or the cloud copy in the query", () => {
    expect(thumbUrl("/pics/a b.jpg", "thumb")).toBe("/api/thumb?file=%2Fpics%2Fa+b.jpg&size=thumb");
    expect(filmUrl("/pics/clip.mov")).toBe("/api/film?file=%2Fpics%2Fclip.mov");
    expect(cloudThumbUrl({ album: "studio/albums/x", entry: "3" })).toBe(
      "/api/albums/thumb?album=studio%2Falbums%2Fx&entry=3",
    );
  });
});
