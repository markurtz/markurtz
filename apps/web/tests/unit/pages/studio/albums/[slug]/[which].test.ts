// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A photo or film page: a photo page previews its own photo, and a film page
// exists only once its film is uploaded; its one row of chips shows its facts, each linked where it
// goes, and its tags, which open Studio's filter once it can filter by them (fixture tags: the
// site's own photos carry none yet).
import { describe, expect, test } from "vitest";
import { hasRoute, renderRoute } from "../../../../../helpers/pages";
import { withTaggedPhotos } from "../../../../../helpers/tags";
import { withSampleRecord } from "../../../../../helpers/page-sample";
import { useTranslations } from "../../../../../../src/i18n/utils";
import { withHdrPhoto } from "../../../../../helpers/hdr";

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
    const chips = [...doc.querySelectorAll(".chip")].map((c) => c.textContent?.trim());
    expect(chips.slice(0, 2)).toEqual(["The Antarctic Peninsula", "Dec 28, 2024"]);
    const share = doc.querySelectorAll("[data-share-copy]");
    expect(share).toHaveLength(3);
  });

  test("a film page shows its film's own facts: when, who and its license", async () => {
    const { doc } = await renderRoute(FILE, { slug: "antarctica", which: "film" });
    const chips = [...doc.querySelectorAll(".dv-chips .chip")].map((c) => c.textContent?.trim());
    expect(chips).toEqual(expect.arrayContaining(["Jan 2, 2025", "Mark Kurtz", "CC BY-NC 4.0"]));
    expect(doc.querySelector("figcaption")?.textContent).toContain("CC BY-NC 4.0");
  });

  test("only an album with an uploaded film has a film page", async () => {
    expect(await hasRoute(FILE, { slug: "antarctica", which: "film" })).toBe(true);
    expect(await hasRoute(FILE, { slug: "brazil-2025", which: "film" })).toBe(false);
  });

  test("a photo its record says something about has an About panel; one it says nothing about has none", async () => {
    const bare = await renderRoute(FILE, { slug: "antarctica", which: "01" });
    expect(bare.doc.querySelector("[data-about]")).toBeNull();
    withSampleRecord("studio/albums/antarctica");
    const { doc } = await renderRoute(FILE, { slug: "antarctica", which: "01" });
    const dlg = doc.querySelector("dialog[data-about]");
    expect(dlg?.querySelector("#about-h")?.textContent).toBe("About this photo");
    expect(dlg?.textContent).toContain("Ushuaia, Argentina");
    expect(doc.querySelector(".dv-acts [data-about-open], [data-about-open]")).not.toBeNull();
  });
});

describe("studio/albums/[slug]/[which].astro's tags", { tags: ["sanity"] }, () => {
  test("a photo with no tags shows no tag chip, and its creator and license link", async () => {
    const { doc } = await renderRoute(FILE, { slug: "antarctica", which: "01" });
    expect(doc.querySelector('.dv-chips a[href*="?tag="]')).toBeNull();
    const links = [...doc.querySelectorAll(".dv-chips a.chip")].map((a) => [
      a.textContent?.trim(),
      a.getAttribute("href"),
    ]);
    expect(links).toContainEqual(["Mark Kurtz", "../../../../about/"]);
    expect(links).toContainEqual(["CC BY-NC 4.0", "../../../../colophon/#licenses"]);
  });

  test("a tag Studio can filter by opens that filter", async () => {
    const pages = await withTaggedPhotos(3, () => import("../../../../../helpers/pages"));
    const { doc } = await pages.renderRoute(FILE, { slug: "tag-north", which: "01" });
    const row = doc.querySelector(`.dv-chips[aria-label="${t("item.factsLabel")}"]`);
    const tags = [...(row?.querySelectorAll('a[href*="?tag="]') ?? [])].map((a) => [
      a.textContent?.trim(),
      a.getAttribute("href"),
    ]);
    expect(tags).toEqual([["penguin", "../../../../studio/?tag=penguin#tag-penguin"]]);
    const plain = [...(row?.querySelectorAll("span.chip--fact") ?? [])].at(-1);
    expect(plain?.textContent?.trim()).toBe("aurora");
  });

  test("its tag chips are the ones the browser tests show", async () => {
    // The site's photos carry no tags yet, so the browser tests (apps/web/tests/e2e/tags.spec.ts)
    // add this snapshot, tests/fixtures/photo-tags.snap, to a built photo page's chips. Rewrite
    // it with `vitest run -u` when a chip's markup changes.
    const pages = await withTaggedPhotos(3, () => import("../../../../../helpers/pages"));
    const { doc } = await pages.renderRoute(FILE, { slug: "tag-north", which: "01" });
    const chips = [...doc.querySelectorAll(".dv-chips > li")].filter((li) =>
      ["penguin", "aurora"].includes(li.textContent?.trim() ?? ""),
    );
    expect(chips).toHaveLength(2);
    const html = [
      // REUSE-IgnoreStart
      "<!-- SPDX-License-Identifier: Apache-2.0 -->",
      "<!-- SPDX-FileCopyrightText: Copyright contributors to the markurtz project -->",
      // REUSE-IgnoreEnd
      ...chips.map((li) => li.outerHTML),
      "",
    ].join("\n");
    await expect(html).toMatchFileSnapshot("../../../../../fixtures/photo-tags.snap");
  });

  test("with the penguin on two photos, it is plain text, not a link", async () => {
    const pages = await withTaggedPhotos(2, () => import("../../../../../helpers/pages"));
    const { doc } = await pages.renderRoute(FILE, { slug: "tag-north", which: "01" });
    expect(doc.querySelector('a[href*="?tag="]')).toBeNull();
    expect(
      [...doc.querySelectorAll(".dv-chips span.chip--fact")]
        .slice(-2)
        .map((s) => s.textContent?.trim()),
    ).toEqual(["penguin", "aurora"]);
  });

  test("the tags sit above the figure, so the caption stays the figure's last child", async () => {
    const pages = await withTaggedPhotos(3, () => import("../../../../../helpers/pages"));
    const { doc } = await pages.renderRoute(FILE, { slug: "tag-north", which: "01" });
    expect(doc.querySelector("figure.item-fig")?.lastElementChild?.tagName).toBe("FIGCAPTION");
    expect(doc.querySelector("figure .dv-chips")).toBeNull();
  });
});

describe("HDR photos", { tags: ["sanity"] }, () => {
  test("an HDR photo's page shows it in HDR, opens the viewer in HDR and says it is HDR", async () => {
    const { renderRoute: renderHdr } = await withHdrPhoto(
      () => import("../../../../../helpers/pages"),
    );
    const { doc } = await renderHdr("studio/albums/[slug]/[which].astro", {
      slug: "hdr-album",
      which: "01",
    });
    expect(doc.querySelector(".item-media source")?.getAttribute("media")).toBe(
      "(dynamic-range: high)",
    );
    expect(doc.querySelector(".item-media img.hdr-full")).not.toBeNull();
    expect(doc.querySelector("[data-full-hdr]")?.getAttribute("data-full-hdr")).toMatch(
      /hdr-album\/01\/2400-0123abcd-hdr\.jpg$/,
    );
    const chip = [...doc.querySelectorAll(".dv-chips a.chip")].find(
      (a) => a.textContent?.trim() === "HDR",
    );
    expect(chip?.getAttribute("href")).toBe("../../../../colophon/#hdr-photos");
  });

  test("an SDR photo's page is as it was: no HDR source, copy or chip", async () => {
    const { renderRoute: renderHdr } = await withHdrPhoto(
      () => import("../../../../../helpers/pages"),
    );
    const { doc } = await renderHdr("studio/albums/[slug]/[which].astro", {
      slug: "hdr-album",
      which: "02",
    });
    expect(doc.querySelector("picture, source, [data-full-hdr]")).toBeNull();
    const chips = [...doc.querySelectorAll(".dv-chips .chip")].map((c) => c.textContent?.trim());
    expect(chips).not.toContain("HDR");
  });
});
