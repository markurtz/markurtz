// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A film player, or its poster while the film has no file (components map row 1).
import { describe, expect, test } from "vitest";
import { mountSample } from "../../support/components";

describe("FilmTag", { tags: ["sanity"] }, () => {
  test("a film still to come shows its poster, named as coming soon with its held marks plain", async () => {
    const img = (await mountSample("FilmTag.astro", { label: "The ⟦film⟧" })).querySelector(
      "img",
    ) as HTMLElement;
    expect(img.getAttribute("alt")).toBe("The film, coming soon");
    expect(img.getAttribute("width")).toBe("960");
  });

  test("an uploaded film plays in a named player; unsized, it reserves no box", async () => {
    const video = (
      await mountSample("FilmTag.astro", {
        film: { src: "https://m.test/f.mp4", poster: "https://m.test/p.jpg" },
        sized: false,
      })
    ).querySelector("video") as HTMLElement;
    expect(video.getAttribute("src")).toBe("https://m.test/f.mp4");
    expect(video.getAttribute("aria-label")).toBe("Film");
    expect(video.hasAttribute("width")).toBe(false);
  });
});
