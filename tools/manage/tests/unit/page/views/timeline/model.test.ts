// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The timeline's layout: moments split at long gaps, drawn by their span; camera columns with the
// phone last; headings; and the stays of the location history in each moment.
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../../../src/page/api.ts";
import { layOver } from "../../../../../src/page/places/model.ts";
import {
  camerasOf,
  MAX_PX,
  MIN_PX,
  momentLabel,
  momentsOf,
  momentSub,
  placeIn,
  staysIn,
} from "../../../../../src/page/views/timeline/model.ts";
import { picture, stack } from "../../../../helpers/page.ts";

const shot = (
  name: string,
  taken: string | undefined,
  camera?: string,
  more: Partial<Picture["facts"]> = {},
): Picture => {
  const p = picture(stack(name, taken), "local");
  const st = p.stack as NonNullable<Picture["stack"]>;
  return { ...p, facts: { ...p.facts, ...more }, stack: { ...st, ...(camera ? { camera } : {}) } };
};

describe("the timeline's layout", { tags: ["smoke"] }, () => {
  test("moments split at long gaps, each as tall as its span allows", () => {
    const moments = momentsOf(
      layOver(
        [
          shot("a.jpg", "2024-12-24 10:00:00"),
          shot("b.jpg", "2024-12-24 11:00:00"),
          shot("c.jpg", "2024-12-24 18:00:00"),
          shot("d.jpg", "2024-12-26 08:00:00"),
          shot("e.jpg", "2024-12-27 08:00:00"),
          shot("f.jpg", "2024-12-27 09:59:00"),
          shot("n.jpg", undefined),
        ],
        [],
      ),
    );
    expect(moments.map((m) => m.pictures.length)).toEqual([2, 1, 1, 2]);
    expect(moments.map((m) => m.height)).toEqual([180, MIN_PX, MIN_PX, 357]);
    expect(
      momentsOf(
        layOver([shot("x.jpg", "2024-12-24 00:00:00"), shot("y.jpg", "2024-12-24 01:59:00")], []),
      ).at(0)?.height,
    ).toBe(357);
    const long = momentsOf(
      layOver(
        Array.from({ length: 12 }, (_, i) =>
          shot(`${i}.jpg`, `2024-12-24 ${String(i * 2).padStart(2, "0")}:00:00`),
        ),
        [],
      ),
    );
    expect(long[0]?.height).toBe(MAX_PX);
  });

  test("where a time falls in a moment", () => {
    expect(placeIn({ from: 0, to: 100 }, 25)).toBe(0.25);
    expect(placeIn({ from: 0, to: 100 }, 200)).toBe(1);
    expect(placeIn({ from: 0, to: 100 }, -5)).toBe(0);
    expect(placeIn({ from: 5, to: 5 }, 5)).toBe(0);
  });

  test("a column per camera, the phone last", () => {
    expect(
      camerasOf(
        layOver(
          [
            shot("p.jpg", "2024-12-24 10:00:00", "Apple iPhone 16 Pro"),
            shot("z.jpg", "2024-12-24 10:00:00", "Sony A7"),
            shot("c.jpg", "2024-12-24 10:00:00", "Canon EOS R8 #9012"),
            shot("u.jpg", "2024-12-24 10:00:00"),
            shot("n.jpg", undefined, "Nikon"),
          ],
          [],
        ),
      ),
    ).toEqual(["Canon EOS R8 #9012", "Sony A7", "Unknown camera", "Apple iPhone 16 Pro"]);
  });

  test("a moment's heading: its day, span, and first scene or town", () => {
    const [m] = momentsOf(
      layOver(
        [
          shot("a.jpg", "2024-12-24 10:02:00", undefined, { town: "Ushuaia" }),
          shot("b.jpg", "2024-12-24 11:40:00", undefined, { scene: ["Places|Antarctica|Lemaire"] }),
        ],
        [],
      ),
    );
    expect(momentLabel(m as never)).toEqual({ day: "Tue, 24 Dec 2024", span: "10:02–11:40" });
    expect(momentSub(m as never)).toBe("Lemaire");
    const [one] = momentsOf(
      layOver([shot("a.jpg", "2024-12-24 10:02:00", undefined, { town: "Ushuaia" })], []),
    );
    expect(momentLabel(one as never).span).toBe("10:02");
    expect(momentSub(one as never)).toBe("Ushuaia");
    const [bare] = momentsOf(layOver([shot("a.jpg", "2024-12-24 10:02:00")], []));
    expect(momentSub(bare as never)).toBeUndefined();
    expect(
      momentLabel({ ...(bare as object), pictures: [{ taken: "0000-00-00 00:00:00" }] } as never)
        .day,
    ).toBe("0000-00-00");
    expect(momentLabel({ ...(bare as object), pictures: [] } as never)).toEqual({
      day: "",
      span: "",
    });
  });

  test("the stays in a moment", () => {
    const stays = [
      { from: 0, to: 50, town: "Ushuaia" },
      { from: 50, to: 60, moving: true },
      { from: 200, to: 300 },
    ];
    expect(staysIn({ from: 40, to: 140 }, stays)).toEqual([
      { stay: stays[0], top: 0, bottom: 0.1 },
      { stay: stays[1], top: 0.1, bottom: 0.2 },
    ]);
  });
});
