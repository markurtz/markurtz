// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// "From my toolkit": the gear a page used, each a chip that opens Toolkit at that piece, and a link that opens Toolkit
// at the first card holding it; nothing at all for a page that used none.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

describe("ToolkitCard", { tags: ["sanity"] }, () => {
  test("names an album's camera, lens, editor and its photos' software, and links to them in Toolkit", async () => {
    const card = (await mountSample("ToolkitCard.astro")).querySelector(".tk-from");
    expect(card?.querySelector("h2")?.textContent?.trim()).toBe("From my toolkit");
    expect([...(card?.querySelectorAll("li") ?? [])].map((li) => li.textContent)).toEqual([
      "EOS R8",
      "RF24-240mm F4-6.3 IS USM",
      "Adobe Lightroom",
      "Adobe Photoshop",
    ]);
    expect(
      [...(card?.querySelectorAll<HTMLAnchorElement>("li a.chip") ?? [])].map((a) =>
        a.getAttribute("href"),
      ),
    ).toEqual([
      "../../../toolkit/?for=studio/albums/antarctica#cameras-eos-r8",
      "../../../toolkit/?for=studio/albums/antarctica#lenses-rf24-240mm-f4-6-3-is-usm",
      "../../../toolkit/?for=studio/albums/antarctica#editing-and-prints-adobe-lightroom",
      "../../../toolkit/?for=studio/albums/antarctica#editing-and-prints-adobe-photoshop",
    ]);
    const link = card?.querySelector(".tk-from-link");
    expect(link?.textContent?.trim()).toBe("See these in my toolkit");
    expect(link?.getAttribute("href")).toBe(
      "../../../toolkit/?for=studio/albums/antarctica#cameras",
    );
  });

  test("a page that used no gear shows nothing", async () => {
    const root = await mountSample("ToolkitCard.astro", { path: "lab/projects/nothing/" });
    expect(root.querySelector(".tk-from")).toBeNull();
  });
});
