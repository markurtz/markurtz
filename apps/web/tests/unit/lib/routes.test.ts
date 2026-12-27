// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
import { describe, expect, test } from "vitest";
import { albumEntry, buildHostedEntry, filmRecord, projectEntry } from "../../helpers/builders";
import { withRecords } from "../../helpers/content";
import { withPlaces } from "../../helpers/places";
import { content } from "../../../src/lib/content";
import type { AlbumPage, ContentError } from "../../../src/lib/content";
import { captureConsole } from "@markurtz/testing/console";
import { withEnv } from "@markurtz/testing/env";
import { publicPaths, routeMeta, routes } from "../../../src/lib/routes";
import { itemPath, studioItemsOf } from "../../../src/lib/studio";

describe("routes", { tags: ["smoke"] }, () => {
  test("every path is unique and is a folder", () => {
    const paths = routes.map((r) => r.path);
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

  test("Studio's map has a title and description of its own", () => {
    const map = routeMeta("studio/map/");
    const studio = routeMeta("studio/");
    expect(map.title).toBe("Studio map");
    expect(map.description).toBe("Where my photos and films were taken, on a map.");
    expect(studio.title).not.toBe(map.title);
    expect(studio.description).not.toBe(map.description);
  });

  test("every Studio item has a page", () => {
    for (const s of content.studio)
      for (const which of studioItemsOf(s))
        expect(routeMeta(itemPath(s, which)).current).toBe("studio/");
  });

  test("an unknown path fails loudly", () => {
    expect(() => routeMeta("nowhere/")).toThrow(/No route/);
  });
});

/** A photo the site has, for a post's picture: the build refuses a key no record holds. */
const PHOTO = content.media.images[0]?.key as string;

describe("routes for records the site has none of yet", { tags: ["sanity"] }, () => {
  test("a project with no photo, a video-only work, a real film, and hosted posts get their rows", async () => {
    const { routeMeta: metaOf } = await withRecords(
      {
        projects: [projectEntry("bare", { title: "Bare" })],
        media: [filmRecord("filmed")],
        studio: [albumEntry("video-only", { yt: "aaaaaaaaaaa" }), albumEntry("filmed")],
        hosted: [
          buildHostedEntry("2026-02-plain", { title: "Plain" }),
          buildHostedEntry("2026-03-pictured", {
            title: "Pictured",
            date: "2026-03-01",
            summary: "Has a photo.",
            img: PHOTO,
          }),
        ],
      },
      () => import("../../../src/lib/routes"),
    );
    expect(metaOf("lab/projects/bare/").image).toBe("lab/projects/bare/01");
    // A video-only album stands for itself with its thumbnail, which no preview crops.
    expect(metaOf("studio/albums/video-only/").image).toBe("yt-aaaaaaaaaaa");
    // An album of a film alone previews the film's poster.
    expect(metaOf("studio/albums/filmed/").image).toBe("studio/albums/filmed/01-poster");
    expect(metaOf("studio/albums/filmed/film/")).toMatchObject({
      image: "",
      film: { key: "studio/albums/filmed/01" },
    });
    expect(metaOf("blog/plain/")).toMatchObject({
      image: "",
      description: undefined,
      current: "blog/",
      article: true,
    });
    // Only a hosted post is an article: Blog's own page and its lists, one folder under it, are not.
    for (const path of ["blog/", "blog/explainers/", "blog/notes/"])
      expect(metaOf(path).article).toBeUndefined();
    expect(metaOf("blog/pictured/")).toMatchObject({
      image: PHOTO,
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

/** The site's pages worked out again with one more album, whose words are these. */
const withAlbum = (words: Partial<AlbumPage>) =>
  withRecords({ studio: [albumEntry("linked", words)] }, () => import("../../../src/lib/routes"));

const PAGE = "studio/albums/linked/page.yaml";

describe("links in pages' words", { tags: ["sanity"] }, () => {
  test("a link to a page the site has, or to another site, passes", async () => {
    const { routeMeta: metaOf } = await withAlbum({
      intro: "[Studio](/studio/) and [elsewhere](https://example.com/x)",
      sections: [{ id: "s", text: "See [the map](/studio/map/#top)." }],
      blocks: [{ id: "b", type: "text", text: "[Home](https://markurtz.com/)" }],
    });
    expect(metaOf("studio/albums/linked/").path).toBe("studio/albums/linked/");
  });

  test("links to no page stop the build, each named with its page document and where it stands", async () => {
    const error = await withAlbum({
      intro: "[gone](/studio/gone/)",
      sections: [{ id: "s", text: "See [the map](/studio/no-map/#top)." }],
      blocks: [
        {
          id: "b",
          type: "text",
          text: "[Home](https://markurtz.com/no-home/) and [Lab](/lab/nope/)",
        },
      ],
    }).catch((e: unknown) => e);
    expect((error as ContentError).name).toBe("ContentError");
    expect((error as ContentError).issues).toEqual([
      `${PAGE}: intro: the link /studio/gone/ goes to no page of the site`,
      `${PAGE}: section "s": the link /studio/no-map/#top goes to no page of the site`,
      `${PAGE}: block "b": the link https://markurtz.com/no-home/ goes to no page of the site`,
      `${PAGE}: block "b": the link /lab/nope/ goes to no page of the site`,
    ]);
  });

  test("on the dev server a broken link is held for its own page, and the others draw", async () => {
    const printed = captureConsole();
    withEnv({ MODE: "development" });
    const { routeMeta: metaOf } = await withAlbum({ intro: "[Lab](/lab/nope/)" });
    const { issueAt } = await import("../../../src/lib/content/dev-issues");
    const line = `${PAGE}: intro: the link /lab/nope/ goes to no page of the site`;
    expect(issueAt("/studio/albums/linked/")?.issues).toEqual([line]);
    expect(issueAt("/studio/")).toBeUndefined();
    expect(metaOf("studio/").path).toBe("studio/");
    expect(printed.error.join("\n")).toContain(line);
  });
});
