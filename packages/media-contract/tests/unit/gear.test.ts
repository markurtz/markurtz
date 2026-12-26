// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { describe, expect, test } from "vitest";
import { gearId, gearKey, gearName } from "../../src/gear";

describe("gear names", { tags: ["sanity"] }, () => {
  test("spells out Canon's short Mark, and keeps every other name", () => {
    expect(gearName("Canon EOS R5m2")).toBe("Canon EOS R5 Mark II");
    expect(gearName("EOS R6m3")).toBe("EOS R6 Mark III");
    expect(gearName("Canon EOS R1m9")).toBe("Canon EOS R1 Mark 9");
    // The first of a line has no Mark to spell.
    expect(gearName("Canon EOS R5m1")).toBe("Canon EOS R5");
    expect(gearName("EOS R6m0")).toBe("EOS R6");
    expect(gearName("  Canon EOS  R8 ")).toBe("Canon EOS R8");
    expect(gearName("RF24-105mm F4-7.1 IS STM")).toBe("RF24-105mm F4-7.1 IS STM");
    expect(gearName("Pixel 11 Pro XL")).toBe("Pixel 11 Pro XL");
    expect(gearName("Arashi Vision Insta360 X4")).toBe("Insta360 X4");
  });

  test("a photo's name and Toolkit's share a key", () => {
    expect(gearKey("Canon EOS R5m2")).toBe(gearKey("EOS R5 Mark II"));
    expect(gearKey("Canon EOS R8")).toBe("eos r8");
    expect(gearKey("RF50mm F1.8 STM")).toBe("rf50mm f1.8 stm");
  });
});

describe("gear ids", { tags: ["sanity"] }, () => {
  test("make a Toolkit item's address from its card and name", () => {
    expect(gearId("woodworking", "Ryobi table saw")).toBe("woodworking-ryobi-table-saw");
    expect(gearId("lenses", " RF 50mm F1.8 ")).toBe("lenses-rf-50mm-f1-8");
  });

  test("keep an accented letter as its plain one, and never end on a hyphen", () => {
    expect(gearId("travel", "Fjällräven Kånken")).toBe("travel-fjallraven-kanken");
    expect(gearId("travel", "Café crème")).toBe("travel-cafe-creme");
    expect(gearId("travel", "???")).toBe("travel-gear");
    expect(gearId("travel", "")).toBe("travel-gear");
  });
});
