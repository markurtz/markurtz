// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A place page: its trail back to the map, the map zoomed to it, the places inside a country with
// several, and its albums, each as its photos from there or, with none, its card.
import { describe, expect, test } from "vitest";
import { content, type Work } from "../../../src/lib/content";
import type { Country } from "../../../src/lib/places";
import { mountSample } from "../../helpers/components";
import { PLACE_COUNTRIES, PLACE_PHOTO } from "../../helpers/places";

const italy = PLACE_COUNTRIES[0] as Country;
const [naples, rome] = italy.places as [Country["places"][number], Country["places"][number]];

describe("PlacePage", { tags: ["sanity"] }, () => {
  test("a country with several places lists them, then its album with its photos", async () => {
    const root = await mountSample("PlacePage.astro");
    expect(root.querySelector("h1")?.textContent).toContain("Italy");
    expect(root.querySelector("#inside-h")?.textContent).toContain("Places in Italy");
    expect(root.querySelectorAll(".smap-pin")).toHaveLength(2);
    expect(root.querySelectorAll(".place-album")).toHaveLength(1);
    const a = root.querySelector(".place-photos a") as HTMLAnchorElement;
    expect(a.getAttribute("aria-label")).toContain("Italy trip");
    expect(a.getAttribute("href")).toMatch(/studio\/albums\/italy-trip\/1\/$/);
  });

  test("one place keeps its country in the trail; an album with no photos from there shows its card", async () => {
    const root = await mountSample("PlacePage.astro", { place: naples });
    expect(root.querySelector("#inside-h")).toBeNull();
    expect(root.querySelector(".ph-up")?.textContent?.trim()).toBe("Italy");
    expect(root.querySelector(".place-photos")).toBeNull();
    expect(root.querySelectorAll(".place-cards")).toHaveLength(1);
    expect(rome.photos["italy-trip"]).toEqual([PLACE_PHOTO]);
  });

  test("an album on YouTube, with no photo pages, links its photos to the album", async () => {
    const yt = content.studio.find((w) => w.photos.length > 0 && w.yt) as Work;
    expect(yt).toBeTruthy();
    const place = { ...rome, albums: [yt], photos: { [yt.slug]: [yt.photos[0]] } };
    const root = await mountSample("PlacePage.astro", { place });
    expect(root.querySelector(".place-photos a")?.getAttribute("href")).toMatch(
      new RegExp(`${yt.slug}/$`),
    );
  });

  test("a photo the album no longer lists links to the album, not to its first photo", async () => {
    const album = italy.places.flatMap((p) => p.albums)[0] as Work;
    const stray = content.media.images.find((i) => !album.photos.includes(i.key))?.key as string;
    const place = { ...rome, photos: { [album.slug]: [stray] } };
    const root = await mountSample("PlacePage.astro", { place });
    const a = root.querySelector(".place-photos a") as HTMLAnchorElement;
    expect(a.getAttribute("href")).toMatch(new RegExp(`studio/albums/${album.slug}/$`));
    expect(a.getAttribute("aria-label")).toBe(album.title);
  });
});
