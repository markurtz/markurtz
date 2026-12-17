// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// An album's page: its details view (cover behind the title, chips for where, when and the gear,
// Share), its moment and story, its description, and every photo on its timeline, the cover photo
// included.
import { describe, expect, test } from "vitest";
import { render, renderRoute, routesOf, type Route } from "../../../../../helpers/pages";
import { withPlaces } from "../../../../../helpers/places";
import type { Work } from "../../../../../../src/lib/content";

const FILE = "studio/albums/[slug]/index.astro";

/** The Antarctica route, with its album changed. */
const antarctica = async (change: Partial<Work> = {}): Promise<Route> => {
  const route = (await routesOf(FILE)).find((r) => r.params["slug"] === "antarctica") as Route;
  const { s } = route.props as { s: Work };
  return { ...route, props: { s: { ...s, ...change } } };
};

/** The photos a rendered album's timeline lists, by their links, and whether it has the film. */
const timeline = async (route: Route): Promise<{ links: string[]; film: boolean }> => {
  const ptl = (await render(route)).doc.querySelector(".ptl") as HTMLElement;
  return {
    links: [...ptl.querySelectorAll("img:not(.pic-blur)")].map((img) =>
      (img.closest("a")?.getAttribute("data-link") ?? "").replace(/^.*\/antarctica\//, ""),
    ),
    film: ptl.hasAttribute("data-film"),
  };
};

describe("studio/albums/[slug]/index.astro", { tags: ["sanity"] }, () => {
  test("an album shows its gear and its description", async () => {
    const album = await renderRoute(FILE, { slug: "antarctica" });
    expect(album.body).toContain("EOS R8");
    expect(
      album.doc.querySelector('.chip[href*="toolkit/?for=studio/albums/antarctica#"]'),
    ).not.toBeNull();
    expect(album.body).not.toContain("[confirm");
    expect(album.head).toMatch(/content="[^"]*: moments from my trip to /);
  });

  test("an album of many trips says so", async () => {
    const { head } = await renderRoute(FILE, { slug: "jetblue-25-for-25" });
    expect(head).toContain("25 for 25: moments from North America, across four countries.");
  });

  test("an album with one uploaded photo and a film shows both on its timeline, the photo as 01", async () => {
    const route = await antarctica();
    expect((route.props as { s: Work }).s.photos).toEqual(["studio/albums/antarctica/01"]);
    expect((route.props as { s: Work }).s.film).toEqual({
      key: "studio/albums/antarctica/02",
      dur: "2:14",
    });
    expect(await timeline(route)).toEqual({ links: ["01/"], film: true });
  });

  test("an album lists every photo on its timeline, the cover first, with a film or without", async () => {
    const photos = ["studio/albums/antarctica/01", "site/avatar", "lab/projects/coffee-table/01"];
    expect(await timeline(await antarctica({ photos, film: undefined }))).toEqual({
      links: ["01/", "2/", "3/"],
      film: false,
    });
    const filmed = await timeline(
      await antarctica({ photos, film: { key: "studio/albums/antarctica/02" } as Work["film"] }),
    );
    expect(filmed.links).toEqual(["01/", "2/", "3/"]);
  });

  test.each([
    [
      "a film and no photos",
      { photos: [], film: { key: "studio/albums/antarctica/02", dur: "1:00" } },
    ],
    [
      "a YouTube video and no photos",
      { photos: ["yt-aaaaaaaaaaa"], yt: "aaaaaaaaaaa", film: undefined },
    ],
    ["nothing uploaded", { photos: ["site/coming-soon"], film: undefined }],
  ])("an album with %s renders, with a picture at its top", async (_shape, change) => {
    const { doc } = await render(await antarctica(change as Partial<Work>));
    expect(
      doc.querySelector(".cin img, .cin video[poster], .dv--behind img, .dv--behind video[poster]"),
    ).not.toBeNull();
  });

  test("an album with nothing uploaded offers no link to a photo page", async () => {
    const { doc } = await render(
      await antarctica({ photos: ["site/coming-soon"], film: undefined }),
    );
    expect(doc.querySelector(".dv--behind .tile-acts, .dv--behind a")?.className).toBe("ph-up");
  });

  test("held marks in an album's moment and story show as markers", async () => {
    const { doc } = await render(await antarctica({ moment: "A ⟦guess⟧.", story: "Day ⟦two⟧." }));
    expect(doc.querySelector(".lede .tbd")?.textContent).toBe("guess");
    expect(doc.querySelector(".story .tbd")?.textContent).toBe("two");
  });

  test("an album taken in several places names each, linked to its page, and has a Map tab", async () => {
    withPlaces();
    const { doc } = await renderRoute(FILE, { slug: "italy-2023" });
    const places = [...doc.querySelectorAll('.dv-chips a[href*="studio/places/"]')];
    expect(places.map((a) => a.textContent?.trim())).toEqual(["Naples, Italy", "Rome, Italy"]);
    expect(places[0]?.getAttribute("href")).toMatch(/studio\/places\/italy\/naples\/$/);
    const tabs = [...doc.querySelectorAll(".dv-tabbar a")];
    expect(
      tabs.map((a) => [a.getAttribute("href"), a.textContent?.replace(/\s+/g, " ").trim()]),
    ).toEqual([
      ["#timeline", expect.stringMatching(/^Timeline ?\d+$/)],
      ["#map", "Map"],
    ]);
    // The map panel pins its places and lists them.
    const map = doc.querySelector("#map");
    expect(map?.querySelectorAll(".smap-pin")).toHaveLength(2);
    expect(map?.querySelectorAll(".place")).toHaveLength(2);
  });

  test("the photos sit in the album grid, each sized by its priority and shape", async () => {
    const { doc } = await renderRoute(FILE, { slug: "antarctica" });
    const tiles = [...doc.querySelectorAll("#timeline .pg-box .gallery.pgrid li")];
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.every((li) => /pg-[123] pg-[lp]/.test(li.className))).toBe(true);
  });

  test("an album in one country names the country, and one with no places has no place link or map tab", async () => {
    withPlaces();
    const one = await renderRoute(FILE, { slug: "jordan-2026" });
    expect(one.doc.querySelector('.dv-chips a[href*="studio/places/"]')?.textContent?.trim()).toBe(
      "Jordan",
    );
    const none = await renderRoute(FILE, { slug: "jetblue-25-for-25" });
    expect(none.doc.querySelector('.dv-chips a[href*="studio/places/"]')).toBeNull();
    expect(
      [...none.doc.querySelectorAll(".dv-tabbar a")].map((a) => a.getAttribute("href")),
    ).toEqual(["#timeline"]);
    expect(none.doc.querySelector("#map")).toBeNull();
  });

  test("every album renders", async () => {
    expect((await routesOf(FILE)).length).toBeGreaterThan(10);
  });
});
