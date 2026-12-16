// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A photo or film page: a photo page previews its own photo, and a film page
// exists only once its film is uploaded; its one row of chips shows its tags, linked once three
// photos carry them (fixture tags: the site's own photos carry none yet).
import { describe, expect, test } from "vitest";
import { hasRoute, renderRoute } from "../../../../../helpers/pages";
import { withTaggedPhotos } from "../../../../../helpers/tags";
import { useTranslations } from "../../../../../../src/i18n/utils";

const t = useTranslations();

const FILE = "studio/albums/[slug]/[which].astro";

describe("studio/albums/[slug]/[which].astro", { tags: ["sanity"] }, () => {
  test("a photo page previews its own photo", async () => {
    const { head } = await renderRoute(FILE, { slug: "antarctica", which: "01" });
    expect(head).toMatch(/og:image" content="[^"]+\/media\/og\/[a-z0-9-]+\.jpg"/);
  });

  test("a photo page has one up link, the album, and its place and day as chips", async () => {
    const { doc } = await renderRoute(FILE, { slug: "antarctica", which: "01" });
    expect([...doc.querySelectorAll("h1 a")].map((a) => a.getAttribute("href"))).toEqual([
      "../../../../studio/albums/antarctica/",
    ]);
    const chips = [...doc.querySelectorAll(".dv-chip")].map((c) => c.textContent?.trim());
    expect(chips.slice(0, 2)).toEqual(["The Antarctic Peninsula", "Dec 28, 2024"]);
    const share = doc.querySelectorAll("[data-share-copy]");
    expect(share).toHaveLength(3);
  });

  test("only an album with an uploaded film has a film page", async () => {
    expect(await hasRoute(FILE, { slug: "antarctica", which: "film" })).toBe(true);
    expect(await hasRoute(FILE, { slug: "brazil-2025", which: "film" })).toBe(false);
  });
});

describe("studio/albums/[slug]/[which].astro's tags", { tags: ["sanity"] }, () => {
  test("a photo with no tags shows no tag line", async () => {
    const { doc } = await renderRoute(FILE, { slug: "antarctica", which: "01" });
    expect(doc.querySelector(".dv-chips a")).toBeNull();
  });

  test("links a tag on three photos to its photos on Studio, and shows one on two as text", async () => {
    const pages = await withTaggedPhotos(3, () => import("../../../../../helpers/pages"));
    const { doc } = await pages.renderRoute(FILE, { slug: "tag-north", which: "01" });
    const tags = doc.querySelector(`.dv-chips[aria-label="${t("item.factsLabel")}"]`);
    expect(tags?.querySelector("a.dv-chip")?.getAttribute("href")).toBe(
      "../../../../studio/?tag=penguin#tag-penguin",
    );
    expect(tags?.querySelector("a.dv-chip")?.textContent?.trim()).toBe("penguin");
    const plain = [...(tags?.querySelectorAll("span.dv-chip--fact") ?? [])].at(-1);
    expect(plain?.textContent?.trim()).toBe("aurora");
    expect(tags?.querySelectorAll("a")).toHaveLength(1);
  });

  test("with the penguin on two photos, it is plain text, not a link", async () => {
    const pages = await withTaggedPhotos(2, () => import("../../../../../helpers/pages"));
    const { doc } = await pages.renderRoute(FILE, { slug: "tag-north", which: "01" });
    expect(
      [...doc.querySelectorAll(".dv-chips span.dv-chip--fact")]
        .slice(-2)
        .map((s) => s.textContent?.trim()),
    ).toEqual(["penguin", "aurora"]);
    expect(doc.querySelector(".dv-chips a")).toBeNull();
  });

  test("the tags sit above the figure, so the caption stays the figure's last child", async () => {
    const pages = await withTaggedPhotos(3, () => import("../../../../../helpers/pages"));
    const { doc } = await pages.renderRoute(FILE, { slug: "tag-north", which: "01" });
    expect(doc.querySelector("figure.item-fig")?.lastElementChild?.tagName).toBe("FIGCAPTION");
    expect(doc.querySelector("figure .dv-chips")).toBeNull();
  });
});
