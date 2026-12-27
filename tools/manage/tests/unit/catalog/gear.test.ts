// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  albumGear,
  learnGear,
  newGearText,
  recordName,
  toolkitNamesIn,
} from "../../../src/catalog/gear.ts";
import { content, siteCopy } from "../../helpers/site.ts";
import { tempFolder } from "../../helpers/temp.ts";

let site = "";

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MANAGE_SITE", site);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Toolkit's page with these rows for its body. */
const toolkit = (...rows: string[]): void =>
  writeFileSync(
    join(site, "src/content/toolkit/page.yaml"),
    ["title: Toolkit", "body:", ...rows, ""].join("\n"),
  );

describe("where new gear goes", { tags: ["sanity"] }, () => {
  test.each([
    ["camera", "Canon EOS R6 Mark II", "Cameras › Canon bodies"],
    // A Canon file with no Make tag names only its model.
    ["camera", "EOS R6 Mark II", "Cameras › Canon bodies"],
    ["camera", "GoPro HERO13 Black", "Cameras › Action and 360"],
    ["camera", "Insta360 X5", "Cameras › Action and 360"],
    ["camera", "Google Pixel 9 Pro", undefined],
    ["lens", "RF15-35mm F2.8 L IS USM", "Lenses › Wide"],
    ["lens", "Canon RF15-35mm F2.8 L IS USM", "Lenses › Wide"],
    ["lens", "RF 15-35mm F2.8 L IS USM", "Lenses › Wide"],
    ["lens", "RF35mm F1.8 MACRO IS STM", "Lenses › Standard"],
    ["lens", "RF100-400mm F5.6-8 IS USM", "Lenses › Telephoto"],
    ["lens", "EF 100-400mm f/4.5-5.6L IS II USM", "Lenses › Telephoto"],
    // The smaller mount's lenses are APS-C whatever their length.
    ["lens", "RF-S55-210mm F5-7.1 IS STM", "Lenses › APS-C"],
    ["lens", "Canon RF-S10-18mm F4.5-6.3 IS STM", "Lenses › APS-C"],
    ["lens", "EF-S10-18mm f/4.5-5.6 IS STM", "Lenses › APS-C"],
    ["lens", "EF-M22mm f/2 STM", "Lenses › APS-C"],
    // An extender is no lens to file, nor is a phone's.
    ["lens", "RF Extender 1.4x", undefined],
    ["lens", "Pixel 9 Pro back camera 6.9mm f/1.68", undefined],
  ])("the %s %s goes to %s", (kind, name, to) => {
    toolkit(
      "  - { gear: Cameras, groups: { Canon bodies: [], Action and 360: [] } }",
      "  - { gear: Lenses, groups: { Wide: [], Standard: [], Telephoto: [], APS-C: [] } }",
    );
    expect(learnGear([{ [kind]: name }], true).map((g) => g.to)).toEqual([to]);
  });
});

describe("Toolkit's names", { tags: ["sanity"] }, () => {
  test("a photo's name becomes Toolkit's, by its key or an exif name", () => {
    toolkit(
      "  - gear: Devices",
      "    groups:",
      "      Every day:",
      "        - Pixel phone: { exif: [Google Pixel 9 Pro] }",
      "        - Kindle: To read on the road.",
      "  - gear: Bodies",
      "    id: cameras",
      "    groups:",
      "      Canon bodies: [EOS R5 Mark II]",
      "    past: [EOS R8]",
    );
    expect(toolkitNamesIn(join(site, "src/content")).map(([, name]) => name)).toEqual([
      "Pixel phone",
      "Pixel phone",
      "Kindle",
      "EOS R5 Mark II",
      "EOS R8",
    ]);
    expect(toolkitNamesIn(join(site, "nowhere"))).toEqual([]);
    expect(recordName("Canon EOS R5m2")).toBe("EOS R5 Mark II");
    expect(recordName("Google Pixel 9 Pro")).toBe("Pixel phone");
    expect(recordName("Canon EOS R6m2")).toBe("EOS R6 Mark II");
    expect(recordName(undefined)).toBeUndefined();
    expect(recordName("Kindle")).toBe("Kindle");
    expect(recordName("EOS R8")).toBe("EOS R8");
    // A Canon card with no lenses group: a lens has a home by its range, but nowhere to go.
    expect(learnGear([{ lens: "RF50mm F1.8 STM" }], false)).toEqual([{ name: "RF50mm F1.8 STM" }]);
  });

  test("a site without a toolkit file spells the names out, as sync would add them", () => {
    const bare = tempFolder("manage-bare-");
    vi.stubEnv("MANAGE_SITE", bare);
    expect(recordName("Canon EOS R5m2")).toBe("EOS R5 Mark II");
    // Two spellings of one camera Toolkit doesn't list: the first met is the one used.
    expect(recordName("Canon EOS R6 Mark ii")).toBe("EOS R6 Mark ii");
    expect(recordName("Canon EOS R6m2")).toBe("EOS R6 Mark ii");
    // Nowhere to add it: it is only listed, and sync goes on.
    expect(learnGear([{ camera: "Canon EOS R5m2" }], false)).toEqual([{ name: "EOS R5 Mark II" }]);
    rmSync(bare, { recursive: true });
  });

  test("a Canon body that isn't an EOS is still known by its maker", () => {
    expect(learnGear([{ camera: "Canon PowerShot G7 X Mark III" }], true)).toEqual([
      { name: "PowerShot G7 X Mark III", to: "Cameras › Canon bodies" },
    ]);
  });

  test("new gear is added once, to its group, and nothing is written on a dry run", () => {
    const before = content(site, "toolkit/page.yaml");
    const shots = [
      { camera: "Canon EOS R6m2", lens: "RF15-35mm F2.8 L IS USM" },
      { camera: "Canon EOS R6m2", lens: "RF15-35mm F2.8 L IS USM" },
      { camera: "Canon EOS R8" },
      {},
    ];
    const dry = learnGear(shots, true);
    expect(dry).toEqual([
      { name: "EOS R6 Mark II", to: "Cameras › Canon bodies" },
      { name: "RF15-35mm F2.8 L IS USM", to: "Lenses › Wide" },
    ]);
    expect(content(site, "toolkit/page.yaml")).toBe(before);
    expect(learnGear(shots, false)).toEqual(dry);
    expect(content(site, "toolkit/page.yaml")).toContain(
      "      Wide: [RF16-28mm F2.8 IS STM, RF15-35mm F2.8 L IS USM]\n",
    );
    expect(recordName("Canon EOS R6m2")).toBe("EOS R6 Mark II");
    expect(learnGear(shots, false)).toEqual([]);
    expect(learnGear([{ camera: "Google Pixel 9 Pro" }], false)).toEqual([
      { name: "Google Pixel 9 Pro" },
    ]);
  });

  test("says where gear Toolkit lacks would go, or what to add", () => {
    expect(newGearText({ name: "EOS R6 Mark II", to: "Cameras › Canon bodies" })).toBe(
      "EOS R6 Mark II (Toolkit's Cameras › Canon bodies could list it)",
    );
    expect(newGearText({ name: "Pixel" })).toContain('add "Pixel" to a group of its gear row');
  });
});

describe("an album's gear", { tags: ["sanity"] }, () => {
  test("each camera and lens once, the most used first", () => {
    expect(
      albumGear([
        { camera: "EOS R8", lens: "RF24-240mm" },
        { camera: "EOS R5 Mark II", lens: "RF100-500mm" },
        { camera: "EOS R5 Mark II" },
      ]),
    ).toEqual({ camera: "EOS R5 Mark II and EOS R8", lenses: "RF24-240mm and RF100-500mm" });
    expect(albumGear([{}, { camera: "Pixel" }])).toEqual({ camera: "Pixel" });
    // A file a partial run left alone still has the name its camera wrote: counted as Toolkit's.
    expect(
      albumGear([{ camera: "Canon EOS R8" }, { camera: "EOS R8" }, { camera: "EOS R5 Mark II" }]),
    ).toEqual({ camera: "EOS R8 and EOS R5 Mark II" });
    expect(albumGear([])).toEqual({});
  });
});
