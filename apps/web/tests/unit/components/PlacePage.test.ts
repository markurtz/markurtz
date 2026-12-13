// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A place page: its trail back to the map, the map zoomed to it, the places inside a country with
// several, and its albums, each as its photos or, with none up yet, its card.
import { describe, expect, test } from "vitest";
import { content } from "../../../src/lib/content";
import { countriesOf, type Country } from "../../../src/lib/places";
import { mountSample } from "../../helpers/components";

const split = countriesOf().find((c) => c.split) as Country;

describe("PlacePage", { tags: ["sanity"] }, () => {
  test("a country with several places lists them, then its albums as cards", async () => {
    const root = await mountSample("PlacePage.astro");
    expect(root.querySelector("h1")?.textContent).toContain(split.name);
    expect(root.querySelector("#inside-h")?.textContent).toContain(`Places in ${split.name}`);
    expect(root.querySelectorAll(".place-album")).toHaveLength(split.albums.length);
    expect(root.querySelectorAll(".place-cards")).toHaveLength(split.albums.length);
  });

  test("one place keeps its country in the trail and shows its photos, linked to their pages", async () => {
    const place = split.places[0] as Country["places"][number];
    const w = place.albums[0] as (typeof content.studio)[number];
    const key = w.photos[0] as string;
    const root = await mountSample("PlacePage.astro", {
      place: { ...place, albums: [w], photos: { [w.slug]: [key] } },
    });
    expect(root.querySelector("#inside-h")).toBeNull();
    expect(root.querySelector(".ph-up")?.textContent?.trim()).toBe(split.name);
    const a = root.querySelector(".place-photos a") as HTMLAnchorElement;
    expect(a.getAttribute("aria-label")).toContain(w.title);
    expect(a.getAttribute("href")).toMatch(/01\/$|1\/$|\/$/);
  });

  test("an album on YouTube, with no photo pages, links its photos to the album", async () => {
    const yt = content.studio.find((w) => w.photos.length > 0 && w.yt);
    expect(yt).toBeTruthy();
    const w = yt as (typeof content.studio)[number];
    const place = {
      ...(split.places[0] as Country["places"][number]),
      albums: [w],
      photos: { [w.slug]: [w.photos[0]] },
    };
    const root = await mountSample("PlacePage.astro", { place });
    expect(root.querySelector(".place-photos a")?.getAttribute("href")).toMatch(
      new RegExp(`${w.slug}/$`),
    );
  });
});
