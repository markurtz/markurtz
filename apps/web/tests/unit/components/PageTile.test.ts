// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// One photo or film in a page's grid: its width and shape, the viewer link, its own page.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { SAMPLE_PATH, withSampleMedia } from "../../helpers/page-sample";

const tile = async (props: Record<string, unknown> = {}): Promise<HTMLElement> =>
  (await mountSample("PageTile.astro", props)).querySelector("li") as HTMLElement;

describe("PageTile", { tags: ["sanity"] }, () => {
  test("a photo: its width and shape, a viewer link to its file, no buttons without a page", async () => {
    const li = await tile();
    expect(li.className).toBe("r-30 pg-1 pg-l");
    expect(li.dataset["cell"]).toBe("i:1");
    const a = li.querySelector("a") as HTMLAnchorElement;
    expect(a.getAttribute("href")).toBe(a.dataset["full"]);
    expect(a.hasAttribute("data-lightbox")).toBe(true);
    expect(li.querySelector(".tile-acts")).toBeNull();
  });

  test("with its own page it links there and has its Share buttons", async () => {
    const li = await tile({
      link: {
        page: "https://markurtz.com/a/1/",
        embed: "https://markurtz.com/embed/a/1/",
        local: "a/1/",
        label: "photo 1",
      },
    });
    expect(li.querySelector("a")?.getAttribute("href")).toBe("a/1/");
    expect(li.querySelector("a")?.dataset["link"]).toBe("https://markurtz.com/a/1/");
    expect(li.querySelectorAll(".tile-acts button").length).toBeGreaterThan(0);
  });

  test("a portrait film plays in the viewer, its poster in the grid", async () => {
    withSampleMedia();
    const li = await tile({
      item: { id: 5, kind: "film", key: `${SAMPLE_PATH}/05`, w: 1080, h: 1920 },
      width: 2,
    });
    expect(li.className).toMatch(/pg-2 pg-p/);
    const a = li.querySelector("a") as HTMLAnchorElement;
    expect(a.dataset["film"]).toMatch(/05/);
    expect(a.hasAttribute("data-full")).toBe(false);
    expect(li.querySelector("img")?.getAttribute("alt")).toBe("Penguins");
    expect(li.querySelector(".pg-play")).not.toBeNull();
  });
});
