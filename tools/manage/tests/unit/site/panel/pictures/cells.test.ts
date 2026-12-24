// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A picture's place and time cells say where each value came from: the file's GPS, a fill, or the
// person, whose own value is never marked as a fill's.
import { cleanup, render } from "@testing-library/react";
import { createElement as h } from "react";
import { afterEach, describe, expect, test } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import { PlaceCell, TimeCell } from "../../../../../src/site/panel/pictures/Cells.tsx";

afterEach(cleanup);

/** A picture whose files say `own`, shown with `facts` (an edit waiting laid over them). */
const picture = (own: Record<string, unknown>, facts: Record<string, unknown> = own): Picture =>
  ({
    id: "/f/a.jpg",
    where: "local",
    facts: { who: [], what: [], scene: [], ...facts },
    stack: { files: [{ file: "/f/a.jpg", name: "a.jpg" }], standings: [], facts: own },
  }) as unknown as Picture;

const TRACK = { how: "auto", text: "Ushuaia", reasons: ["From your track"] } as const;

describe("where a place came from", { tags: ["smoke"] }, () => {
  test("a place you set is plain and yours, even where a fill would name a source", () => {
    const set = picture(
      { lat: -54.79, lon: -68.29 },
      { lat: -54.79, lon: -68.29, town: "Ushuaia" },
    );
    const { container } = render(h(PlaceCell, { picture: set, guess: TRACK, needed: true }));
    const fill = container.querySelector(".k-fill") as HTMLElement;
    expect(fill.className).toBe("k-fill typed");
    expect(fill.title).toBe("Set by you");
    expect(container.querySelector(".ic")).toBeNull();
  });

  test("the file's own place says GPS in the file; a fill's keeps its spark", () => {
    const own = picture({ town: "Ushuaia", country: "Argentina" });
    const file = render(h(PlaceCell, { picture: own, needed: true, short: true }));
    expect((file.container.querySelector(".k-fill") as HTMLElement).title).toBe(
      "Ushuaia, Argentina · From GPS in the file",
    );
    cleanup();
    const filled = render(h(PlaceCell, { picture: picture({}), guess: TRACK, needed: true }));
    expect(filled.container.querySelector(".k-fill")?.className).toBe("k-fill auto");
    cleanup();
    // A fill sure of a place the file has too keeps its spark, with the file's words.
    const both = render(h(PlaceCell, { picture: own, guess: TRACK, needed: true }));
    const fill = both.container.querySelector(".k-fill") as HTMLElement;
    expect([fill.className, fill.textContent]).toEqual(["k-fill auto", "Ushuaia, Argentina"]);
  });

  test("a time you shifted is yours too", () => {
    const shifted = picture(
      { taken: "2024:12:24 07:18:00" },
      { taken: "2024:12:24 10:18:00", zone: "-03:00" },
    );
    const { container } = render(h(TimeCell, { picture: shifted, needed: true }));
    expect((container.querySelector(".k-fill") as HTMLElement).title).toContain("Set by you");
  });
});
