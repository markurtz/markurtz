// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Time tool's sums: exact times (the rest move with the earliest), shifts, zones keeping the
// moment or the clock, each place's zone, lining a camera up with the phone, and the changes.
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../../src/page/api.ts";
import { keyOfPicture, layOver } from "../../../../src/page/places/model.ts";
import {
  cameraOf,
  momentOf,
  moveTimes,
  opText,
  pairShift,
  parseLocal,
  timeChanges,
  whenText,
} from "../../../../src/page/time/model.ts";
import { cloudPicture, picture, stack } from "../../../helpers/page.ts";

const zoned = (name: string, taken: string, zone?: string, camera?: string): Picture => {
  const p = picture(stack(name, taken), "local");
  const st = p.stack as NonNullable<Picture["stack"]>;
  return {
    ...p,
    facts: { ...p.facts, ...(zone ? { zone } : {}) },
    stack: { ...st, ...(camera ? { camera } : {}) },
  };
};

const a = zoned("a.jpg", "2024-12-24 10:00:00", "-03:00", "Canon EOS R8 #9012");
const b = zoned("b.jpg", "2024-12-24 11:30:00.25", "-03:00", "Canon EOS R8 #9012");
const c = zoned("c.jpg", "2024-12-24 12:00:00");
const none = picture(stack("n.jpg", undefined), "local");

describe("the Time tool's sums", { tags: ["smoke"] }, () => {
  test("reads a typed time, and only a real one", () => {
    expect(parseLocal("2024-12-24 10:00")).toBe("2024-12-24 10:00:00");
    expect(parseLocal("2024-12-24T10:00:30")).toBe("2024-12-24 10:00:30");
    expect(parseLocal("2024-06-31 10:00")).toBeUndefined();
    expect(parseLocal("yesterday")).toBeUndefined();
  });

  test("a moment, and a time for people", () => {
    expect(momentOf({ taken: "2024-12-24 10:00:00", zone: "-03:00" })).toBe(
      Date.UTC(2024, 11, 24, 13),
    );
    expect(momentOf({ taken: "2024-12-24 10:00:00" })).toBe(Date.UTC(2024, 11, 24, 10));
    expect(momentOf({})).toBeUndefined();
    expect(whenText({ taken: "2024-12-24 10:00:00", zone: "-03:00" })).toBe(
      "24 Dec 2024 10:00:00 UTC−03:00",
    );
    expect(whenText({ taken: "2024-12-24 10:00:00" })).toBe("24 Dec 2024 10:00:00");
    expect(whenText({})).toBe("no time");
  });

  test("an exact time moves the earliest there, and the rest with it", () => {
    const moved = moveTimes(layOver([b, a, none], []), {
      kind: "exact",
      taken: "2024-12-24 11:00:00",
    });
    expect(moved.map((m) => [m.picture.id, m.after.taken])).toEqual([
      [b.id, "2024-12-24 12:30:00.25"],
      [a.id, "2024-12-24 11:00:00"],
    ]);
    expect(moveTimes(layOver([a], []), { kind: "exact", taken: "2024-12-24 10:00:00" })).toEqual(
      [],
    );
  });

  test("a shift, and lining a camera up", () => {
    expect(moveTimes(layOver([a], []), { kind: "shift", ms: -1_800_000 })[0]?.after).toEqual({
      taken: "2024-12-24 09:30:00",
      zone: "-03:00",
    });
    expect(moveTimes(layOver([a], []), { kind: "pair", ms: 60_000 })[0]?.after.taken).toBe(
      "2024-12-24 10:01:00",
    );
    expect(
      pairShift(
        { taken: "2024-12-24 10:00:00", zone: "-03:00" },
        { taken: "2024-12-24 08:00:00", zone: "-05:00" },
      ),
    ).toBe(0);
    expect(pairShift({ taken: "2024-12-24 10:00:00" }, { taken: "2024-12-24 10:00:30.6" })).toBe(
      31_000,
    );
    expect(pairShift({}, { taken: "2024-12-24 10:00:00" })).toBeUndefined();
    // A camera with no zone reads what the phone read: not the phone's time in UTC.
    expect(
      pairShift({ taken: "2024-12-24 10:00:00" }, { taken: "2024-12-24 10:05:00", zone: "-03:00" }),
    ).toBe(300_000);
    expect(
      pairShift({ taken: "2024-12-24 10:00:00", zone: "+01:00" }, { taken: "2024-12-24 10:05:00" }),
    ).toBe(300_000);
  });

  test("a zone keeps the moment or the clock; a name gives that day's offset", () => {
    const moment = moveTimes(layOver([a, c], []), { kind: "zone", zone: "-05:00", keep: "moment" });
    expect(moment.map((m) => m.after)).toEqual([
      { taken: "2024-12-24 08:00:00", zone: "-05:00" },
      // With no zone, there is no moment to keep: the clock stays.
      { taken: "2024-12-24 12:00:00", zone: "-05:00" },
    ]);
    expect(
      moveTimes(layOver([a], []), { kind: "zone", zone: "-05:00", keep: "clock" })[0]?.after,
    ).toEqual({
      taken: "2024-12-24 10:00:00",
      zone: "-05:00",
    });
    expect(
      moveTimes(layOver([a], []), { kind: "zone", zone: "Europe/Paris", keep: "clock" })[0]?.after
        .zone,
    ).toBe("+01:00");
    expect(
      moveTimes(layOver([a], []), { kind: "zone", zone: "Nowhere/Land", keep: "clock" }),
    ).toEqual([]);
    expect(
      moveTimes(layOver([b], []), { kind: "zone", zone: "-05:00", keep: "moment" })[0]?.after.taken,
    ).toBe("2024-12-24 09:30:00.25");
    // Near a clock change, keeping the moment takes the offset the zone kept at that moment:
    // 01:30 -07:00 is 08:30 UTC, after New York's clocks went forward (04:30 -04:00), even though
    // New York read 01:30 under -05:00.
    const early = zoned("e.jpg", "2024-03-10 01:30:00", "-07:00");
    expect(
      moveTimes(layOver([early], []), { kind: "zone", zone: "America/New_York", keep: "moment" })[0]
        ?.after,
    ).toEqual({ taken: "2024-03-10 04:30:00", zone: "-04:00" });
    // In the hour a fall-back repeats, the moment decides which of the two it was: 06:30 UTC is
    // 01:30 the second time, under -05:00 (the wall time alone would say -04:00).
    const repeated = zoned("f.jpg", "2024-11-03 06:30:00", "+00:00");
    expect(
      moveTimes(layOver([repeated], []), {
        kind: "zone",
        zone: "America/New_York",
        keep: "moment",
      })[0]?.after,
    ).toEqual({ taken: "2024-11-03 01:30:00", zone: "-05:00" });
  });

  test("each picture's place's zone; a picture with none stays", () => {
    const zones = new Map([
      [a.id, "-03:00"],
      [c.id, "+01:00"],
    ]);
    const moved = moveTimes(layOver([a, b, c], []), { kind: "place", zones, keep: "clock" });
    expect(moved.map((m) => [m.picture.id, m.after.zone])).toEqual([[c.id, "+01:00"]]);
  });

  test("a place's zone by name is read at the clock or the moment, as Keep says", () => {
    // 03:30 in New York on 10 March 2024 is past the spring change (UTC−04:00), but the moment
    // the wrong +01:00 says (02:30 UTC) is the evening before, still UTC−05:00.
    const off = zoned("d.jpg", "2024-03-10 03:30:00", "+01:00", "Canon EOS R8 #9012");
    const zones = new Map([[off.id, "America/New_York"]]);
    const clock = moveTimes(layOver([off], []), { kind: "place", zones, keep: "clock" });
    expect(clock[0]?.after).toEqual({ taken: "2024-03-10 03:30:00", zone: "-04:00" });
    const moment = moveTimes(layOver([off], []), { kind: "place", zones, keep: "moment" });
    expect(moment[0]?.after).toEqual({ taken: "2024-03-09 21:30:00", zone: "-05:00" });
  });

  test("words for each kind, and one change a picture", () => {
    expect(opText({ kind: "exact", taken: "2024-12-24 10:00:00" })).toBe(
      "Time set to 2024-12-24 10:00:00",
    );
    expect(opText({ kind: "shift", ms: 3_600_000 })).toBe("Time +1h");
    expect(opText({ kind: "pair", ms: -60_000 })).toBe("Lined up with the phone, -1m");
    expect(opText({ kind: "zone", zone: "-03:00", keep: "clock" })).toBe(
      "Zone UTC−03:00, keeping the clock",
    );
    expect(opText({ kind: "place", zones: new Map(), keep: "moment" })).toBe(
      "Zone from place, keeping the moment",
    );
    const op = { kind: "zone" as const, zone: "-05:00", keep: "moment" as const };
    const changes = timeChanges(moveTimes(layOver([a, c], []), op), op);
    expect(changes).toEqual([
      expect.objectContaining({
        id: `time:${keyOfPicture(a)}`,
        title: "Zone UTC−05:00, keeping the moment: a.jpg",
        set: { taken: "2024-12-24 08:00:00", zone: "-05:00" },
        targets: [
          { ref: { files: [a.id] }, was: { taken: "2024-12-24 10:00:00", zone: "-03:00" } },
        ],
      }),
      expect.objectContaining({ set: { zone: "-05:00" } }),
    ]);
  });

  test("a second move keeps the first: each change holds the time and zone against the files", () => {
    const zone = { kind: "zone" as const, zone: "-05:00", keep: "clock" as const };
    const [first] = timeChanges(moveTimes(layOver([a], []), zone), zone);
    expect(first?.set).toEqual({ zone: "-05:00" });
    const shift = { kind: "shift" as const, ms: 3_600_000 };
    const [second] = timeChanges(moveTimes(layOver([a], [first!]), shift), shift);
    // The same id replaces the first, and still sets its zone.
    expect(second).toMatchObject({
      id: first?.id,
      set: { taken: "2024-12-24 11:00:00", zone: "-05:00" },
      targets: [{ was: { taken: "2024-12-24 10:00:00", zone: "-03:00" } }],
    });
    // Moved back to where the files are, it sets nothing.
    const back = { kind: "shift" as const, ms: -3_600_000 };
    const plainZone = { kind: "zone" as const, zone: "-03:00", keep: "clock" as const };
    const [home] = timeChanges(moveTimes(layOver([a], [second!]), back), back);
    const [unset] = timeChanges(moveTimes(layOver([a], [home!]), plainZone), plainZone);
    expect(unset?.set).toEqual({});
  });

  test("a time typed with a T lays over as the files write it", () => {
    const typed = { ...timeChanges([], { kind: "shift", ms: 0 }), length: 0 };
    expect(typed).toHaveLength(0);
    const change = {
      id: "t",
      title: "t",
      set: { taken: "2024-12-24T09:30:00" },
      add: [],
      remove: [],
      targets: [{ ref: { files: [a.id] }, was: {} }],
      source: "edit" as const,
    };
    const [laid] = layOver([a], [change]);
    expect(laid?.taken).toBe("2024-12-24 09:30:00");
    expect(momentOf({ taken: laid?.taken, zone: "-03:00" })).toBe(Date.UTC(2024, 11, 24, 12, 30));
    expect(momentOf({ taken: "soon", zone: "-03:00" })).toBeUndefined();
  });

  test("a picture's camera", () => {
    expect(cameraOf(a)).toBe("Canon EOS R8 #9012");
    expect(cameraOf(cloudPicture(1))).toBe("Unknown camera");
  });
});
