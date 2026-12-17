// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A film player, or its poster while the film has no file.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("FilmTag", { tags: ["sanity"] }, () => {
  test("a film still to come shows a film drawing, named as not posted yet with its held marks plain", async () => {
    const root = await mountSample("FilmTag.astro", { label: "The ⟦film⟧" });
    const soon = root.querySelector(".film-soon") as HTMLElement;
    expect(soon.getAttribute("role")).toBe("img");
    expect(soon.getAttribute("aria-label")).toBe("The film, not posted yet");
    expect(soon.querySelector("[data-page-art]")?.getAttribute("data-page-art")).toBe("film-play");
    const other = await mountSample("FilmTag.astro", { label: "F", art: "film-cap" });
    expect(other.querySelector("[data-page-art]")?.getAttribute("data-page-art")).toBe("film-cap");
  });

  test("an uploaded film plays in a named player; unsized, it reserves no box", async () => {
    const video = (
      await mountSample("FilmTag.astro", {
        film: { src: "https://m.test/f.mp4", big: null, poster: "https://m.test/p.jpg" },
        sized: false,
      })
    ).querySelector("video") as HTMLElement;
    expect(video.getAttribute("src")).toBe("https://m.test/f.mp4");
    expect(video.getAttribute("aria-label")).toBe("Film");
    expect(video.hasAttribute("width")).toBe(false);
  });

  test("a film with a 4K copy plays it on screens wider than 1920 px, and 1080p elsewhere", async () => {
    const video = (
      await mountSample("FilmTag.astro", {
        film: { src: "https://m.test/1080.mp4", big: "https://m.test/2160.mp4", poster: "p.jpg" },
        label: "Iceland",
      })
    ).querySelector("video") as HTMLElement;
    expect(video.hasAttribute("src")).toBe(false);
    expect(video.getAttribute("width")).toBe("960");
    expect(
      [...video.querySelectorAll("source")].map((s) => [
        s.getAttribute("src"),
        s.getAttribute("media"),
      ]),
    ).toEqual([
      ["https://m.test/2160.mp4", "(min-width: 1921px)"],
      ["https://m.test/1080.mp4", null],
    ]);
  });
});
