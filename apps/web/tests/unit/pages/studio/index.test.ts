// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Studio: an album card for every album, and the photo tag filter over fixture tags.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../helpers/pages";
import { useTranslations } from "../../../../src/i18n/utils";
import { TAG_ALBUMS, withTaggedPhotos } from "../../../helpers/tags";

const t = useTranslations();

const FILE = "studio/index.astro";
const HEADER = [
  // REUSE-IgnoreStart
  "<!-- SPDX-License-Identifier: Apache-2.0 -->",
  "<!-- SPDX-FileCopyrightText: Copyright contributors to the markurtz project -->",
  // REUSE-IgnoreEnd
];

describe("studio/index.astro", { tags: ["sanity"] }, () => {
  test("shows a card for every album", async () => {
    const { doc } = await renderRoute(FILE);
    expect(doc.querySelectorAll("article.gc").length).toBeGreaterThan(10);
  });

  test("fits each year to its albums' priorities, Antarctica leading 2024", async () => {
    const { doc } = await renderRoute(FILE);
    const y2024 = [...doc.querySelectorAll("#y-2024 article.gc a")].map((a) =>
      a.getAttribute("href"),
    );
    expect(y2024[0]).toBe("../studio/albums/antarctica/");
    // A featured album with photos takes the widest place in its year.
    const widths = [...doc.querySelectorAll("#y-2024 li[data-w]")].map((li) =>
      Number(li.getAttribute("data-w")),
    );
    expect(widths[0]).toBe(Math.max(...widths));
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
      [
        "tag-south",
        TAG_ALBUMS.south.title,
        ["../studio/albums/tag-south/01/", "../studio/albums/tag-south/02/"],
      ],
      ["tag-north", TAG_ALBUMS.north.title, ["../studio/albums/tag-north/01/"]],
    ]);
    // Each album group carries the album's list attributes, so the list's filters narrow it too.
    const south = set?.querySelector("[data-album=tag-south]");
    expect(south?.getAttribute("data-f-region")).toBe("polar");
    expect(south?.getAttribute("data-year")).toBe(TAG_ALBUMS.south.date.slice(0, 4));
    expect(south?.hasAttribute("data-item")).toBe(false);
  });

  test("its menu and its photos are the ones the browser tests show", async () => {
    // The site's photos carry no tags yet, so the browser tests (apps/web/tests/e2e/tags.spec.ts)
    // put this snapshot, tests/fixtures/studio-tags.snap, into the built Studio page. Rewrite it
    // with `vitest run -u` when the page's tag markup changes.
    const pages = await withTaggedPhotos(3, () => import("../../../helpers/pages"));
    const { doc } = await pages.renderRoute(FILE);
    const html = [
      ...HEADER,
      doc.querySelector(".tag-pick")?.outerHTML,
      "<!-- results -->",
      doc.querySelector("[data-tag-results]")?.outerHTML,
      "",
    ].join("\n");
    await expect(html).toMatchFileSnapshot("../../../fixtures/studio-tags.snap");
  });

  test("leaves out a tag on only two photos, and with it the whole filter", async () => {
    const pages = await withTaggedPhotos(2, () => import("../../../helpers/pages"));
    const { doc } = await pages.renderRoute(FILE);
    expect(doc.querySelector("select[name=tag]")).toBeNull();
    expect(doc.querySelector("[data-tag-results]")).toBeNull();
  });
});
