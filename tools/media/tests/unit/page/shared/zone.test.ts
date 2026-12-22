// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A time zone for people: against UTC, named where the place is known.
import { describe, expect, test } from "vitest";
import { namedZone, zoneInUse, zoneLabel, zoneUsed } from "../../../../src/page/shared/zone.ts";

describe("time zones for people", { tags: ["smoke"] }, () => {
  test("an offset reads against UTC, with a true minus", () => {
    expect(zoneLabel("-03:00")).toBe("UTC\u221203:00");
    expect(zoneLabel("+0530")).toBe("UTC+05:30");
    expect(zoneLabel("Z")).toBe("UTC");
    expect(zoneLabel("+00:00")).toBe("UTC");
    expect(zoneLabel("America/New_York")).toBe("America/New_York");
    expect(namedZone("America/New_York", "-05:00")).toBe("America/New_York (UTC\u221205:00)");
  });

  test("the zone in use, named when the place agrees, the place's beside it when not", () => {
    const ny = "America/New_York";
    expect(zoneInUse("-05:00", "2024-12-24 10:00:00", ny)).toBe(
      "In use: America/New_York (UTC\u221205:00)",
    );
    expect(zoneInUse("-05:00", "2024-07-04 10:00:00", ny)).toBe(
      "In use: UTC\u221205:00. Where it was taken: America/New_York (UTC\u221204:00).",
    );
    expect(zoneInUse("-05:00", "2024-12-24T10:00:00.25", ny)).toBe(
      "In use: America/New_York (UTC\u221205:00)",
    );
    expect(zoneInUse("-05:00", "sometime", "Etc/GMT+5")).toBe("In use: Etc/GMT+5 (UTC\u221205:00)");
    expect(zoneInUse("-05:00", "2024-12-24 10:00:00")).toBe("In use: UTC\u221205:00");
    expect(zoneInUse("-05:00", undefined, "Not/AZone")).toBe("In use: UTC\u221205:00");
    expect(zoneInUse("+00:00", undefined, "Etc/UTC")).toBe("In use: Etc/UTC (UTC)");
    expect(zoneInUse("odd")).toBe("In use: odd");
  });

  test("a typed zone, as the Time tool would use it", () => {
    expect(zoneUsed("")).toBeUndefined();
    expect(zoneUsed("-3:00")).toBeUndefined();
    expect(zoneUsed("-03:00")).toBe("Uses UTC\u221203:00");
    expect(zoneUsed("America/New_York", "2024-07-04 10:00:00")).toBe(
      "Uses America/New_York (UTC\u221204:00)",
    );
    expect(zoneUsed("Europe/London")).toBe("Uses Europe/London (UTC)");
    expect(zoneUsed("Mars/Olympus")).toBeUndefined();
    // A time written with a T reads as one; one that can't be read has no offset, and no crash.
    expect(zoneUsed("America/New_York", "2024-07-04T10:00:00")).toBe(
      "Uses America/New_York (UTC\u221204:00)",
    );
    expect(zoneUsed("America/New_York", "July 4th")).toBeUndefined();
  });
});
