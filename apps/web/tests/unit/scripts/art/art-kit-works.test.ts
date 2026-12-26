// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The works' kit: an album's prints, a film's player and a project's plan, each moving and then
// back at its still.
import { describe, expect, test } from "vitest";
import type { Motion } from "../../../../src/scripts/art/art-draw";
import { work } from "../../../../src/scripts/art/art-kit-works";
import { look, stage } from "../../../helpers/art-stage";

type Draw = Parameters<typeof work>[0]["draw"];
const motion = (draw: Draw): Motion => work({ group: "studio", lines: [], draw }).mot;

describe("work", { tags: ["sanity"] }, () => {
  test("prints swing into the stack, and the photo fades in as it rises", () => {
    const st = stage({}, {}, {});
    const mot = motion(({ fan, rise }) => (on, _, q) => {
      fan(on, q);
      rise(on, q, 2);
    });
    mot(st, "fn", 0, 0);
    expect(look(st, 0).transform).toBe("rotate(9.00 1367.5 324.4)");
    expect(look(st, 1).transform).toBe("rotate(-7.00 1412.5 313)");
    expect(look(st, 2)).toMatchObject({ transform: "translate(0 70.00)", shown: false });
    mot(st, "fn", 0.675, 0);
    expect(look(st, 2)).toMatchObject({ transform: "translate(0 35.00)", opacity: "0.5" });
    mot(st, "fn", 1, 0);
    expect([0, 1, 2].map((i) => look(st, i).transform)).toEqual([
      "rotate(0.00 1367.5 324.4)",
      "rotate(0.00 1412.5 313)",
      "translate(0 0.00)",
    ]);
  });

  test("a player's playhead runs out and back while its captions write in", () => {
    const st = stage({ bb: [0, 0, 20, 10] }, {}, {}, {});
    const mot = motion(({ player }) => player(0, 1, 200, [2, 3]));
    mot(st, "fn", 0.11, 0);
    expect(look(st, 0).transform).toContain("translate(10.00 5.00) scale(1.14 1.14)");
    expect([look(st, 2).shown, look(st, 3).shown]).toEqual([false, false]);
    mot(st, "fn", 0.76, 0);
    expect(look(st, 1).transform).toBe("translate(200.00 0)");
    expect([look(st, 2).shown, look(st, 3).shown]).toEqual([true, true]);
    mot(st, "post", 1, 0);
    expect([0, 1].map((i) => look(st, i).transform)).toEqual([null, null]);
    mot(st, "pre", 0, 0);
    expect(look(st, 2).shown).toBe(false);
  });

  test("a player with no captions needs no more parts than its button and playhead", () => {
    const st = stage({}, {});
    motion(({ player }) => player(0, 1, 100))(st, "fn", 0.76, 0);
    expect(look(st, 1).transform).toBe("translate(100.00 0)");
  });

  test("a plan's square slides in, then its lines draw one after another", () => {
    const st = stage({}, {}, {});
    const mot = motion(({ plan }) => plan(0, [1, 2]));
    mot(st, "fn", 0, 0);
    expect(look(st, 0).transform).toBe("translate(60.00 0)");
    mot(st, "fn", 0.32, 0);
    expect(look(st, 1).dash).toEqual(["50 120", "50 120"]);
    expect(look(st, 2).shown).toBe(false);
    mot(st, "pre", 0, 0);
    expect(look(st, 0).transform).toBeNull();
    expect([look(st, 1).shown, look(st, 2).shown]).toEqual([false, false]);
  });
});
