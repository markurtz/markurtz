// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The scenes' kit: the shared moves, and moving by x and y.
import { describe, expect, test } from "vitest";
import { scene } from "../../../../src/scripts/art/art-kit-scenes";
import { look, stage } from "../../../helpers/art-stage";

describe("scene", { tags: ["sanity"] }, () => {
  test("a drawing's motion moves its parts with the kit", () => {
    const { mot, motif } = scene({
      group: "general",
      lines: [],
      draw:
        ({ T, tr, rest }) =>
        (st, ph, q) => {
          if (ph === "fn") T(st, [0], `${tr(10 * q)} ${tr(1, 2)}`);
          else rest(st, ph, [1]);
        },
    });
    const st = stage({}, {});
    expect(motif).toBe("dashdot");
    mot(st, "fn", 0.5, 0);
    expect(look(st, 0).transform).toBe("translate(5.00 0.00) translate(1.00 2.00)");
    mot(st, "pre", 0, 0);
    expect([look(st, 0).transform, look(st, 1).shown]).toEqual([null, false]);
  });
});
