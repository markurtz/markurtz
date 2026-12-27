// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Place names for points: a named place or town, else its region, else degrees; never how far a
// town is. Each spot asked once.
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  degrees,
  forgetNames,
  nameOf,
  placeName,
  spotKey,
  usePlaceNames,
} from "../../../../../src/site/panel/places/names.ts";

const NAMES_AT_ONCE = 4;

describe("a point's name", { tags: ["smoke"] }, () => {
  const p = { lat: -64.8234, lon: -63.4912 };
  test("in degrees, by spot", () => {
    expect(degrees(p)).toBe("64.82°S 63.49°W");
    expect(degrees({ lat: 48.85, lon: 2.35 })).toBe("48.85°N 2.35°E");
    expect(spotKey(p)).toBe("-64.82,-63.49");
  });
  test("the named place or town at it, its region, or degrees", () => {
    expect(nameOf({ location: "Neko Harbor", town: "X", country: "Antarctica" }, p)).toBe(
      "Neko Harbor",
    );
    expect(nameOf({ town: "Ushuaia", country: "Argentina" }, p)).toBe("Ushuaia");
    expect(nameOf({ state: "Tierra del Fuego", country: "Argentina" }, p)).toBe("Tierra del Fuego");
    expect(nameOf({ country: "Antarctica" }, p)).toBe("Antarctica");
    expect(nameOf(null, p)).toBe("64.82°S 63.49°W");
  });
});

describe("asking for names", { tags: ["smoke"] }, () => {
  let asked: string[];
  let fail: boolean;
  beforeEach(() => {
    forgetNames();
    asked = [];
    fail = false;
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      if (fail) return Response.json({ error: "no" }, { status: 500 });
      return Response.json({ name: { location: "Port Lockroy" }, town: null });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  test("once a spot, even while it is being asked", async () => {
    const [a, b] = await Promise.all([
      placeName({ lat: 1.001, lon: 2.001 }),
      placeName({ lat: 1.002, lon: 2.002 }),
    ]);
    expect([a, b]).toEqual(["Port Lockroy", "Port Lockroy"]);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("/places/near?lat=1.0010&lon=2.0010");
  });

  test("one that can't be asked reads as degrees, and is asked again", async () => {
    fail = true;
    expect(await placeName({ lat: 1, lon: 2 })).toBe("1.00°N 2.00°E");
    fail = false;
    expect(await placeName({ lat: 1, lon: 2 })).toBe("Port Lockroy");
    expect(asked).toHaveLength(2);
  });

  test("a few at a time, each name shown as it comes", async () => {
    const waiting: (() => void)[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      await new Promise<void>((go) => {
        waiting.push(go);
      });
      return Response.json({ name: { location: `Spot ${asked.indexOf(url)}` }, town: null });
    });
    const points = Array.from({ length: 6 }, (_, i) => ({ lat: i, lon: 0 }));
    const { result } = renderHook(() => usePlaceNames(points));
    // Four are asked; the other two wait their turn.
    await waitFor(() => expect(asked).toHaveLength(NAMES_AT_ONCE));
    // One answers: its name shows though the rest are still out, and the next is asked.
    act(() => waiting[0]?.());
    await waitFor(() => expect(result.current({ lat: 0, lon: 0 })).toBe("Spot 0"));
    expect(result.current({ lat: 1, lon: 0 })).toBe("1.00°N 0.00°E");
    await waitFor(() => expect(asked).toHaveLength(NAMES_AT_ONCE + 1));
    for (let i = 1; i < 6; i += 1) {
      // oxlint-disable-next-line no-await-in-loop -- each answer lets the next be asked
      await waitFor(() => expect(waiting.length).toBeGreaterThan(i));
      act(() => waiting[i]?.());
    }
    await waitFor(() => expect(result.current({ lat: 5, lon: 0 })).toBe("Spot 5"));
  });

  test("a stand-in given while the place service is out is asked for again", async () => {
    forgetNames();
    let later = true;
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      return Response.json({
        name: later ? { country: "Antarctica", later: true } : { location: "Neko Harbor" },
      });
    });
    const p = { lat: -64.84, lon: -62.53 };
    expect(await placeName(p)).toBe("Antarctica");
    later = false;
    expect(await placeName(p)).toBe("Neko Harbor");
    // Its own name is kept.
    expect(await placeName(p)).toBe("Neko Harbor");
    expect(asked).toHaveLength(2);
  });

  test("the hook gives degrees until a name is known", async () => {
    const points = [{ lat: 5, lon: 6 }];
    const { result, rerender } = renderHook(() => usePlaceNames(points));
    expect(result.current({ lat: 5, lon: 6 })).toBe("5.00°N 6.00°E");
    await waitFor(() => expect(result.current({ lat: 5, lon: 6 })).toBe("Port Lockroy"));
    // Drawn again with nothing new, it is the same function: what was worked out from it holds.
    const was = result.current;
    rerender();
    expect(result.current).toBe(was);
    renderHook(() => usePlaceNames([]));
    expect(asked).toHaveLength(1);
  });
});
