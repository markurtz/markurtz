// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Studio: an album card for every album, and the photo tag filter over fixture tags.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../helpers/pages";
import { useTranslations } from "../../../../src/i18n/utils";
import { TAG_ALBUMS, withTaggedPhotos } from "../../../helpers/tags";

const t = useTranslations();

const FILE = "studio/index.astro";

describe("studio/index.astro", { tags: ["sanity"] }, () => {
  test("shows a card for every album", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelectorAll("article.gc").length).toBeGreaterThan(10);
  });

  test("lists the albums with photos before those still to come, Antarctica leading", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelector("[data-pinned] a")?.getAttribute("href")).toBe(
      "../studio/antarctica/",
    );
    for (const rail of doc.querySelectorAll("section.rail")) {
      const soon = [...rail.querySelectorAll("article.gc")].map((a) =>
        (a.textContent ?? "").includes(t("studio.photosSoon")),
      );
      expect(soon.slice(soon.indexOf(true) < 0 ? soon.length : soon.indexOf(true))).not.toContain(
        false,
      );
    }
    const y2024 = [...doc.querySelectorAll("#y-2024 article.gc a")].map((a) =>
      a.getAttribute("href"),
    );
    expect(y2024[0]).toBe("../studio/antarctica/");
  });
});

describe("studio/index.astro's tag filter", { tags: ["sanity"] }, () => {
  test("offers nothing about tags while no photo carries one", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelector("select[name=tag]")).toBeNull();
    expect(doc.querySelector("[data-tag-results]")).toBeNull();
  });

  test("offers a tag on three photos, its photos grouped by album in Studio's order", async () => {
    const pages = await withTaggedPhotos(3, () => import("../../../helpers/pages"));
    const { doc } = await pages.renderRoute(FILE);
    const menu = doc.querySelector<HTMLSelectElement>("select#tag[name=tag][data-extra]");
    expect([...(menu?.options ?? [])].map((o) => [o.value, o.textContent?.trim()])).toEqual([
      ["", t("tags.all")],
      ["penguin", "penguin (3)"],
    ]);
    expect(doc.querySelector(`label[for="tag"]`)?.textContent?.trim()).toBe(t("tags.label"));
    const set = doc.querySelector("[data-tag-results] #tag-penguin[data-tag=penguin]");
    expect(set?.getAttribute("aria-labelledby")).toBe("tag-penguin-h");
    expect(doc.getElementById("tag-penguin-h")?.textContent?.trim()).toBe("Photos tagged penguin");
    const groups = [...(set?.querySelectorAll("[data-album]") ?? [])].map((g) => [
      g.getAttribute("data-album"),
      g.querySelector("h3")?.textContent?.trim(),
      [...g.querySelectorAll("li a")].map((a) => a.getAttribute("href")),
    ]);
    expect(groups).toEqual([
      ["tag-south", TAG_ALBUMS.south.title, ["../studio/tag-south/1/", "../studio/tag-south/2/"]],
      ["tag-north", TAG_ALBUMS.north.title, ["../studio/tag-north/1/"]],
    ]);
    // Each album group carries the album's list attributes, so the list's filters narrow it too.
    const south = set?.querySelector("[data-album=tag-south]");
    expect(south?.getAttribute("data-f-region")).toBe("polar");
    expect(south?.getAttribute("data-year")).toBe(String(TAG_ALBUMS.south.year));
    expect(south?.hasAttribute("data-item")).toBe(false);
  });

  test("leaves out a tag on only two photos, and with it the whole filter", async () => {
    const pages = await withTaggedPhotos(2, () => import("../../../helpers/pages"));
    const { doc } = await pages.renderRoute(FILE);
    expect(doc.querySelector("select[name=tag]")).toBeNull();
    expect(doc.querySelector("[data-tag-results]")).toBeNull();
  });
});
