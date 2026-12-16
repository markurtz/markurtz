// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A photo or film page: a photo page previews its own photo, and a film page
// exists only once its film is uploaded; a photo shows its tags, linked once three photos carry
// them (fixture tags: the site's own photos carry none yet).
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

  test("a photo page says when it was taken, under its place", async () => {
    const { html } = await renderRoute(FILE, { slug: "antarctica", which: "01" });
    expect(html).toMatch(/class="muted item-meta item-details"[^]*?Dec 28, 2024/);
  });

  test("only an album with an uploaded film has a film page", async () => {
    expect(await hasRoute(FILE, { slug: "antarctica", which: "film" })).toBe(true);
    expect(await hasRoute(FILE, { slug: "brazil-2025", which: "film" })).toBe(false);
  });
});

describe("studio/albums/[slug]/[which].astro's tags", { tags: ["sanity"] }, () => {
  test("a photo with no tags shows no tag line", async () => {
    const { doc } = await renderRoute(FILE, { slug: "antarctica", which: "01" });
    expect(doc.querySelector(".item-tags")).toBeNull();
  });

  test("links a tag on three photos to its photos on Studio, and shows one on two as text", async () => {
    const pages = await withTaggedPhotos(3, () => import("../../../../../helpers/pages"));
    const { doc } = await pages.renderRoute(FILE, { slug: "tag-north", which: "01" });
    const tags = doc.querySelector(".item-tags ul[aria-labelledby=item-tags-h]");
    expect(doc.getElementById("item-tags-h")?.textContent?.trim()).toBe(t("tags.photo"));
    expect(tags?.querySelector("a.tag-chip")?.getAttribute("href")).toBe(
      "../../../../studio/?tag=penguin#tag-penguin",
    );
    expect(tags?.querySelector("a.tag-chip")?.textContent?.trim()).toBe("penguin");
    const plain = tags?.querySelector("span.tag-chip--plain");
    expect(plain?.textContent?.trim()).toBe("aurora");
    expect(tags?.querySelectorAll("a")).toHaveLength(1);
  });

  test("with the penguin on two photos, it is plain text, not a link", async () => {
    const pages = await withTaggedPhotos(2, () => import("../../../../../helpers/pages"));
    const { doc } = await pages.renderRoute(FILE, { slug: "tag-north", which: "01" });
    expect(
      [...doc.querySelectorAll(".item-tags span.tag-chip--plain")].map((s) =>
        s.textContent?.trim(),
      ),
    ).toEqual(["penguin", "aurora"]);
    expect(doc.querySelector(".item-tags a")).toBeNull();
  });

  test("the tags sit under the figure, not inside it, so the caption stays the figure's last child", async () => {
    const pages = await withTaggedPhotos(3, () => import("../../../../../helpers/pages"));
    const { doc } = await pages.renderRoute(FILE, { slug: "tag-north", which: "01" });
    expect(doc.querySelector("figure.item-fig")?.lastElementChild?.tagName).toBe("FIGCAPTION");
    expect(doc.querySelector("figure .item-tags")).toBeNull();
    expect(doc.querySelector("figure.item-fig + .item-tags")).not.toBeNull();
  });
});
