// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The list beside a map: a country with one place is one row; a country with several lists each,
// with its country; inside a country, the places alone.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { PLACE_COUNTRIES } from "../../helpers/places";

const rows = (root: HTMLElement): [string, string, string][] =>
  [...root.querySelectorAll(".place")].map((li) => [
    li.querySelector("a")?.textContent?.trim() ?? "",
    li.querySelector("a")?.getAttribute("href") ?? "",
    li.querySelector("small")?.textContent?.trim() ?? "",
  ]);

describe("PlaceList", { tags: ["sanity"] }, () => {
  test("lists every place, splitting countries with several", async () => {
    const root = await mountSample("PlaceList.astro");
    expect(root.querySelector("h2")?.id).toBe("places-h");
    expect(rows(root)).toEqual([
      ["Naples", "../../studio/places/italy/naples/", "Italy · 1 album"],
      ["Rome", "../../studio/places/italy/rome/", "Italy · 1 album"],
      ["Jordan", "../../studio/places/jordan/", "1 album"],
    ]);
  });

  test("inside a country, lists its places without the country", async () => {
    const root = await mountSample("PlaceList.astro", {
      countries: [PLACE_COUNTRIES[1]],
      inside: true,
    });
    expect(rows(root)).toEqual([["Petra", "../../studio/places/jordan/", "1 album"]]);
  });

  test("labelled, each place carries its pin's label for the toolbar's filters", async () => {
    const root = await mountSample("PlaceList.astro", { labelled: true });
    expect(
      [...root.querySelectorAll<HTMLElement>(".place")].map((li) => li.dataset["label"]),
    ).toEqual(["Naples, Italy", "Rome, Italy", "Jordan"]);
    const plain = await mountSample("PlaceList.astro");
    expect(plain.querySelector(".place")?.hasAttribute("data-label")).toBe(false);
  });
});
