// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The shared marker-line field (art-scripts map rows 1 and 2): the same markup for the same seed
// and a different field for another; each motif draws its rows, and `none` draws plain lines; rows
// stop around the icon.
import { beforeAll, describe, expect, test } from "vitest";
import { art, loadRuntime } from "../../../support/art-host";

const MOTIFS = [
  "bars",
  "gantt",
  "miles",
  "ruler",
  "dims",
  "center",
  "film",
  "focus",
  "wave",
  "sig",
  "dashdot",
  "each",
];
const VB = [0, 0, 1000, 500];
/** An icon 200 units wide in the middle of the frame, with a ring of outline points. */
const ICON = {
  bb: [400, 150, 600, 350],
  pts: Array.from({ length: 64 }, (_, i) => [
    500 + 100 * Math.cos(i / 10),
    250 + 100 * Math.sin(i / 10),
  ]),
};

beforeAll(async () => {
  await loadRuntime("art-field2");
});

describe("Field2.build", { tags: ["sanity"] }, () => {
  test("the same seed gives the same field, and another seed a different one", () => {
    const a = art().Field2.build(VB, ICON, { motif: "bars", seed: 3 });
    expect(art().Field2.build(VB, ICON, { motif: "bars", seed: 3 })).toBe(a);
    expect(art().Field2.build(VB, ICON, { motif: "bars", seed: 4 })).not.toBe(a);
  });

  test.each(MOTIFS)("%s draws its rows beside the shared lines", (motif) => {
    const field = art().Field2.build(VB, ICON, { motif });
    const plain = art().Field2.build(VB, ICON, { motif: "none" });
    expect(field).not.toBe(plain);
    expect(field).toMatch(/^<g class="fld" opacity="0\.5">/);
    expect(field).toContain('<path class="f"');
  });

  test.each([
    ["whisper", "0.3"],
    ["quiet", "0.5"],
    ["present", "0.78"],
  ])("the %s strength sets the field's opacity", (strength, opacity) => {
    expect(art().Field2.build(VB, ICON, { strength })).toContain(`opacity="${opacity}"`);
  });

  test("with no outline points, rows run straight through; the default is plain lines", () => {
    const open = art().Field2.build(VB, { bb: ICON.bb }, {});
    const hugging = art().Field2.build(VB, ICON, {});
    expect(open).not.toBe(hugging);
    expect(art().Field2.TH).toBeLessThan(0);
  });

  test("a field in a small frame leaves out dots that fall outside it", () => {
    const small = art().Field2.build([450, 200, 100, 100], ICON, { motif: "dashdot" });
    const big = art().Field2.build([0, 0, 4000, 4000], ICON, { motif: "dashdot" });
    expect((small.match(/<circle/g) ?? []).length).toBeLessThan(
      (big.match(/<circle/g) ?? []).length,
    );
  });
});
