// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
import { describe, expect, test } from "vitest";
import { buildFilm, buildHostedEntry, buildWork, buildProjectRecord } from "../../helpers/builders";
import { withRecords } from "../../helpers/content";
import { withPlaces } from "../../helpers/places";
import { content } from "../../../src/lib/content";
import { embedPaths, publicPaths, routeMeta, routes } from "../../../src/lib/routes";
import { itemPath, studioItemsOf } from "../../../src/lib/studio";

describe("routes", { tags: ["smoke"] }, () => {
  test("every path is unique and is a folder", () => {
    const paths = [...routes.map((r) => r.path), ...embedPaths];
    expect(new Set(paths).size).toBe(paths.length);
    for (const p of paths) expect(p === "" || p.endsWith("/")).toBe(true);
  });

  test("every page has a title, and every indexed page but Home a description", () => {
    expect(routes.filter((r) => !r.title)).toEqual([]);
    expect(routes.filter((r) => !r.home && !r.noindex && !r.description)).toEqual([]);
  });

  test("the sitemap's paths leave out embeds, the link-expired page and pages kept out of search", () => {
    expect(publicPaths().some((p) => p.startsWith("embed/"))).toBe(false);
    expect(publicPaths()).not.toContain("link-expired/");
    expect(publicPaths()).not.toContain("lab/experiments/");
  });

  test("every Studio item has a page and an embed page", () => {
    for (const s of content.studio)
      for (const which of studioItemsOf(s)) {
        expect(routeMeta(itemPath(s, which)).current).toBe("studio/");
        expect(embedPaths).toContain(`embed/${itemPath(s, which)}`);
      }
  });

  test("an unknown path fails loudly", () => {
    expect(() => routeMeta("nowhere/")).toThrow(/No route/);
  });
});

describe("routes for records the site has none of yet", { tags: ["sanity"] }, () => {
  test("a project with no photo, a video-only work, a real film, and hosted posts get their rows", async () => {
    const { routeMeta: metaOf } = await withRecords(
      {
        projects: [buildProjectRecord({ slug: "bare", title: "Bare", order: 9001 })],
        media: { films: [buildFilm({ key: "studio/filmed/film" })] },
        studio: [
          buildWork({ slug: "video-only", yt: "aaaaaaaaaaa", photos: [], order: 9001 }),
          buildWork({
            slug: "filmed",
            photos: [],
            film: { key: "studio/filmed/film", dur: "1:00" },
            order: 9002,
          }),
        ],
        hosted: [
          buildHostedEntry("2026-02-plain", { title: "Plain" }),
          buildHostedEntry("2026-03-pictured", {
            title: "Pictured",
            date: "2026-03-01",
            excerpt: "Has a photo.",
            img: "site/avatar",
          }),
        ],
      },
      () => import("../../../src/lib/routes"),
    );
    expect(metaOf("lab/projects/bare/").image).toBe("");
    // A video-only album stands for itself with its thumbnail, which no preview crops.
    expect(metaOf("studio/albums/video-only/").image).toBe("yt-aaaaaaaaaaa");
    expect(metaOf("studio/albums/filmed/film/")).toMatchObject({
      image: "",
      film: { key: "studio/filmed/film" },
    });
    expect(metaOf("blog/plain/")).toMatchObject({
      image: "",
      description: undefined,
      current: "blog/",
    });
    expect(metaOf("blog/pictured/")).toMatchObject({
      image: "site/avatar",
      description: "Has a photo.",
    });
  });
});

describe("place pages", { tags: ["sanity"] }, () => {
  test("are worked out from the albums' places as they are now", () => {
    expect(() => routeMeta("studio/places/italy/naples/")).toThrow(/No route/);
    withPlaces();
    expect(routeMeta("studio/places/italy/naples/").title).toBe("Naples");
  });
});
