// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Capture times: parsing what cameras and the sheet write, zones, shifts and UTC.
import { describe, expect, test } from "vitest";
import {
  exifDate,
  hundredthsOf,
  instant,
  localAt,
  normalZone,
  offsetAt,
  offsetIn,
  parseShift,
  parseStamp,
  shiftLocal,
  shiftText,
  wallMs,
  zoneAt,
  zoneFor,
  zoneMinutes,
  zoneOf,
} from "../../../src/meta/times.ts";

describe("times", { tags: ["sanity"] }, () => {
  test("parses EXIF, XMP and sheet times, with hundredths and zones", () => {
    expect(parseStamp("2024:12:24 10:00:00")).toEqual({ local: "2024-12-24 10:00:00" });
    expect(parseStamp("2024:12:24 10:00:00", "5")).toEqual({ local: "2024-12-24 10:00:00.50" });
    expect(parseStamp("2024-12-24T10:00:00.123-03:00")).toEqual({
      local: "2024-12-24 10:00:00.12",
      zone: "-03:00",
    });
    expect(parseStamp("2024:12:24 10:00:00Z")?.zone).toBe("+00:00");
    expect(parseStamp("2024:12:24 10:00:00+0530")?.zone).toBe("+05:30");
    expect(parseStamp("2024:12:24 10:00:00+15:00")).toEqual({ local: "2024-12-24 10:00:00" });
    expect(parseStamp("0000:00:00 00:00:00")).toBeUndefined();
    expect(parseStamp("yesterday")).toBeUndefined();
  });

  test("zones", () => {
    expect(normalZone("+03:61")).toBeUndefined();
    expect(normalZone("3")).toBeUndefined();
    // A true minus, as the panel shows a zone, pastes back as one.
    expect(normalZone("\u221203:00")).toBe("-03:00");
    expect(zoneMinutes("-03:30")).toBe(-210);
    expect(zoneMinutes("+05:45")).toBe(345);
    expect(zoneOf(-210)).toBe("-03:30");
    expect(zoneOf(0)).toBe("+00:00");
  });

  test("instants, local times and shifts", () => {
    expect(wallMs("1970-01-01 00:00:01.50")).toBe(1500);
    expect(instant("2024-12-24 10:00:00", "-03:00")).toBe(Date.UTC(2024, 11, 24, 13));
    expect(localAt(Date.UTC(2024, 11, 24, 13), "-03:00", false)).toBe("2024-12-24 10:00:00");
    expect(localAt(Date.UTC(2024, 11, 24, 13, 0, 0, 250), "+00:00", true)).toBe(
      "2024-12-24 13:00:00.25",
    );
    expect(shiftLocal("2024-12-24 23:30:00", 3_600_000)).toBe("2024-12-25 00:30:00");
    expect(shiftLocal("2024-12-24 23:30:00.50", -1000)).toBe("2024-12-24 23:29:59.50");
    expect(exifDate("2024-12-24 10:00:00.50")).toBe("2024:12:24 10:00:00");
    expect(hundredthsOf("2024-12-24 10:00:00.50")).toBe("50");
    expect(hundredthsOf("2024-12-24 10:00:00")).toBeUndefined();
  });

  test("shifts as people type them", () => {
    expect(parseShift("+1h02m")).toBe(3_720_000);
    expect(parseShift("-30m")).toBe(-1_800_000);
    expect(parseShift("45s")).toBe(45_000);
    expect(parseShift("+1d")).toBe(86_400_000);
    expect(parseShift("-01:02")).toBe(-3_720_000);
    expect(parseShift("+00:00:30")).toBe(30_000);
    expect(parseShift("+")).toBeUndefined();
    expect(parseShift("soon")).toBeUndefined();
    // As people write them: a fraction, spaces, minutes with no unit after hours, a minus sign.
    expect(parseShift("+1.5h")).toBe(5_400_000);
    expect(parseShift("+2h 59m")).toBe(10_740_000);
    expect(parseShift("+1h30")).toBe(5_400_000);
    expect(parseShift("\u22122H")).toBe(-7_200_000);
    expect(parseShift("30")).toBeUndefined();
    expect(parseShift("1d30")).toBeUndefined();
    expect(shiftText(3_720_000)).toBe("+1h02m");
    expect(shiftText(-1_800_000)).toBe("-30m");
    expect(shiftText(5000)).toBe("+5s");
    expect(shiftText(0)).toBe("+0s");
    // A second rounded up carries into the minutes and the hours.
    expect(shiftText(59_600)).toBe("+1m");
    expect(shiftText(3_599_600)).toBe("+1h");
  });

  test("zone names at a date, daylight saving included", () => {
    expect(offsetIn("America/New_York", "2024-07-01 12:00:00")).toBe("-04:00");
    expect(offsetIn("America/New_York", "2024-01-01 12:00:00")).toBe("-05:00");
    expect(offsetIn("UTC", "2024-01-01 12:00:00")).toBe("+00:00");
    expect(offsetIn("Nowhere/Town", "2024-01-01 12:00:00")).toBeUndefined();
    expect(offsetIn("America/New_York", "not a time")).toBeUndefined();
    expect(offsetAt("America/New_York", Number.NaN)).toBeUndefined();
    expect(zoneFor("-03:00", "2024-01-01 12:00:00")).toBe("-03:00");
    expect(zoneFor("Asia/Kolkata", "2024-01-01 12:00:00")).toBe("+05:30");
    // At an instant: 01:30 happens twice in New York on 3 November 2024.
    expect(offsetAt("America/New_York", Date.UTC(2024, 10, 3, 5, 30))).toBe("-04:00");
    expect(offsetAt("America/New_York", Date.UTC(2024, 10, 3, 6, 30))).toBe("-05:00");
    expect(offsetAt("Nowhere/Town", 0)).toBeUndefined();
    expect(zoneAt("-03:00", 0)).toBe("-03:00");
    expect(zoneAt("Asia/Kolkata", 0)).toBe("+05:30");
  });
});
