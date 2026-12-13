// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A country's page: one for every country an album was taken in.
import { describe, expect, test } from "vitest";
import { countriesOf } from "../../../../../../src/lib/places";
import { renderRoute, routesOf } from "../../../../../helpers/pages";

const FILE = "studio/places/[country]/index.astro";

describe("studio/places/[country]/index.astro", { tags: ["sanity"] }, () => {
  test("every country has a page, titled with its name", async () => {
    const countries = countriesOf();
    expect((await routesOf(FILE)).map((r) => r.params["country"])).toEqual(
      countries.map((c) => c.slug),
    );
    const c = countries[0];
    const { doc } = await renderRoute(FILE, { country: c?.slug ?? "" });
    expect(doc.querySelector("h1")?.textContent).toContain(c?.name);
    expect(doc.querySelector("[data-map]")).not.toBeNull();
  });
});
