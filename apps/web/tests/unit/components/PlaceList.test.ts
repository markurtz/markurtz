// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The list beside a map: a country with one place is one row; a country with several lists each,
// with its country; inside a country, the places alone.
import { describe, expect, test } from "vitest";
import { countriesOf } from "../../../src/lib/places";
import { mountSample } from "../../helpers/components";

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
    const all = rows(root);
    const split = countriesOf().find((c) => c.split);
    const whole = countriesOf().find((c) => !c.split);
    expect(split && whole).toBeTruthy();
    const p = split?.places[0];
    expect(all).toContainEqual([
      p?.name,
      `../../studio/places/${split?.slug}/${p?.slug}/`,
      expect.stringContaining(split?.name ?? "?"),
    ]);
    expect(all.find((r) => r[0] === whole?.name)?.[1]).toBe(`../../studio/places/${whole?.slug}/`);
    expect(all.some((r) => / 1 album$|^1 album$/.test(r[2]))).toBe(true);
  });

  test("inside a country, lists its places without the country", async () => {
    const one = countriesOf().find((c) => !c.split);
    const root = await mountSample("PlaceList.astro", { countries: [one], inside: true });
    expect(rows(root)).toEqual([
      [
        one?.places[0]?.name,
        `../../studio/places/${one?.slug}/`,
        expect.stringMatching(/^\d+ albums?$/),
      ],
    ]);
  });
});
