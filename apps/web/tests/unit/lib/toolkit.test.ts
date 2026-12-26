// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Toolkit's gear, as projects, recipes and albums name it: what matches, what fails, and an album's
// cameras and lenses.
// @vitest-environment node
import { describe, expect, test } from "vitest";
import type { Toolkit } from "../../../src/lib/content/schema";
import {
  albumGearNames,
  gearFor,
  gearId,
  gearIndex,
  gearIssues,
  toolkitHref,
  toolkitKey,
  toolkitSections,
} from "../../../src/lib/toolkit";

const TOOLKIT: Toolkit = {
  updated: "now",
  sections: [
    {
      id: "studio",
      name: "Studio",
      cards: [
        {
          id: "cameras",
          name: "Cameras",
          summary: "Bodies.",
          groups: [
            { name: "Past gear", past: true, items: [{ name: "EOS R8" }] },
            { name: "Bodies", items: [{ name: "EOS R5 Mark II" }] },
          ],
        },
        {
          id: "lenses",
          name: "Lenses",
          summary: "Glass.",
          groups: [{ name: "Zoom", items: [{ name: "RF24-240mm F4-6.3 IS USM" }] }],
        },
        { id: "bags", name: "Bags", summary: "Soon.", hidden: true, groups: [] },
      ],
    },
    {
      id: "kitchen",
      name: "Kitchen",
      cards: [{ id: "pans", name: "Pans", summary: "None.", groups: [] }],
    },
  ],
};

const INDEX = gearIndex(TOOLKIT);

describe("toolkit gear", { tags: ["sanity"] }, () => {
  test("Toolkit's page shows only cards with something in them, past gear last", () => {
    const shown = toolkitSections(TOOLKIT);
    expect(shown.map((s) => s.cards.map((c) => c.id))).toEqual([["cameras", "lenses"]]);
    expect(shown[0]?.cards[0]?.groups.map((g) => g.name)).toEqual(["Bodies", "Past gear"]);
  });

  test("the index holds each piece by its name, with its card and whether it's past gear", () => {
    expect([...INDEX.values()]).toEqual([
      { name: "EOS R5 Mark II", card: "cameras", id: "cameras-eos-r5-mark-ii", past: false },
      { name: "EOS R8", card: "cameras", id: "cameras-eos-r8", past: true },
      {
        name: "RF24-240mm F4-6.3 IS USM",
        card: "lenses",
        id: "lenses-rf24-240mm-f4-6-3-is-usm",
        past: false,
      },
    ]);
  });

  test("a link to Toolkit names the page it came from as Toolkit's marks name it", () => {
    const ctx = { href: (path: string): string => `/${path}` };
    expect(toolkitKey("lab/projects/bench/")).toBe("lab/projects/bench");
    expect(toolkitKey("lab/projects/bench")).toBe("lab/projects/bench");
    expect(toolkitHref(ctx, "lab/projects/bench/", "saw")).toBe(
      `/toolkit/?for=${toolkitKey("lab/projects/bench/")}#saw`,
    );
  });

  test("a piece's address is its card and its name, in lower case with dashes", () => {
    expect(gearId("woodworking", "Ryobi table saw")).toBe("woodworking-ryobi-table-saw");
    expect(gearId("lenses", " RF 50mm F1.8 ")).toBe("lenses-rf-50mm-f1-8");
  });

  test("names match in any case, with Canon left off and spaces evened, in Toolkit's order, each once", () => {
    expect(
      gearFor(INDEX, ["rf24-240mm  F4-6.3 IS USM", "Canon EOS R8", "eos r8", "Phone"]).map(
        (g) => g.name,
      ),
    ).toEqual(["EOS R8", "RF24-240mm F4-6.3 IS USM"]);
    expect(gearFor(INDEX, [])).toEqual([]);
  });

  test("a camera's own short name, and an item's exif names, find it too", () => {
    const index = gearIndex({
      ...TOOLKIT,
      sections: [
        {
          id: "devices",
          name: "Devices",
          cards: [
            {
              id: "phones",
              name: "Phones",
              summary: "Phones.",
              groups: [
                {
                  name: "Every day",
                  items: [{ name: "Pixel", exif: ["Google Pixel 9 Pro", "Pixel 9 Pro"] }],
                },
              ],
            },
          ],
        },
        ...TOOLKIT.sections,
      ],
    });
    expect(
      gearFor(index, ["Canon EOS R5m2", "Google Pixel 9 Pro", "Pixel 9 Pro"]).map((g) => g.name),
    ).toEqual(["Pixel", "EOS R5 Mark II"]);
  });

  test("a name Toolkit's page doesn't show is an issue", () => {
    expect(gearIssues(INDEX, ["EOS R8", "A spoon"])).toEqual([
      `gear: "A spoon" isn't in Toolkit; use its name there (src/content/toolkit/page.yaml)`,
    ]);
  });

  test("an album's gear is its facts and its photos', split at commas and and", () => {
    expect(
      albumGearNames({ camera: "Canon EOS R5 Mark II and EOS R8, Phone" }, [
        { camera: "Canon EOS R8", lens: "RF24-240mm F4-6.3 IS USM" },
        {},
      ]),
    ).toEqual([
      "Canon EOS R5 Mark II",
      "EOS R8",
      "Phone",
      "Canon EOS R8",
      "RF24-240mm F4-6.3 IS USM",
    ]);
    expect(albumGearNames({ camera: "GoPro", lenses: "A and B" }, [])).toEqual(["GoPro", "A", "B"]);
  });
});
