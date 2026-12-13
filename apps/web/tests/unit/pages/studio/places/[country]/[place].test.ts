// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A place's page: only inside a country with two or more places.
import { describe, expect, test } from "vitest";
import { countriesOf } from "../../../../../../src/lib/places";
import { renderRoute, routesOf } from "../../../../../helpers/pages";

const FILE = "studio/places/[country]/[place].astro";

describe("studio/places/[country]/[place].astro", { tags: ["sanity"] }, () => {
  test("only places in a country with several get pages", async () => {
    const want = countriesOf()
      .filter((c) => c.split)
      .flatMap((c) => c.places.map((p) => `${c.slug}/${p.slug}`));
    const got = (await routesOf(FILE)).map((r) => `${r.params["country"]}/${r.params["place"]}`);
    expect(got).toEqual(want);
    const [country, place] = (want[0] ?? "").split("/");
    const { doc } = await renderRoute(FILE, { country: country ?? "", place: place ?? "" });
    expect(doc.querySelectorAll(".smap-pin")).toHaveLength(1);
  });
});
