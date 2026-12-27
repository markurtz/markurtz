// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Place names for points: a named place or town, else its region, else degrees; never how far a
// town is. Each spot asked once.
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { pageLoad } from "../../../../helpers/page-load.ts";

const modules = () => import("../../../../../src/site/panel/places/names.ts");
let panel: Awaited<ReturnType<typeof modules>>;

/** What a point reads as, once its name has been asked for. */
const named = async (p: { lat: number; lon: number }): Promise<string> => {
  const points = [p];
  const { result, unmount } = renderHook(() => panel.usePlaceNames(points));
  await act(() => new Promise<void>((done) => setTimeout(done, 5)));
  const name = result.current(p);
  unmount();
  return name;
};

const NAMES_AT_ONCE = 4;

describe("asking for names", { tags: ["smoke"] }, () => {
  let asked: string[];
  let fail: boolean;
  /** What the tool names a point. */
  let name: Record<string, unknown> | null;
  beforeEach(async () => {
    panel = await pageLoad(modules);
    asked = [];
    fail = false;
    name = { location: "Port Lockroy" };
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      if (fail) return Response.json({ error: "no" }, { status: 500 });
      return Response.json({ name, town: null });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  test("a point in degrees, each half with its side", () => {
    expect(panel.degrees({ lat: -64.8234, lon: -63.4912 })).toBe("64.82°S 63.49°W");
    expect(panel.degrees({ lat: 48.85, lon: 2.35 })).toBe("48.85°N 2.35°E");
  });

  test("the named place or town at it, its region, or degrees", async () => {
    const read: string[] = [];
    for (const [i, found] of [
      { location: "Neko Harbor", town: "X", country: "Antarctica" },
      { town: "Ushuaia", country: "Argentina" },
      { state: "Tierra del Fuego", country: "Argentina" },
      { country: "Antarctica" },
      null,
    ].entries()) {
      name = found;
      // oxlint-disable-next-line no-await-in-loop -- each point is asked about with its own answer
      read.push(await named({ lat: i, lon: 0 }));
    }
    expect(read).toEqual([
      "Neko Harbor",
      "Ushuaia",
      "Tierra del Fuego",
      "Antarctica",
      "4.00°N 0.00°E",
    ]);
  });

  test("once a spot, even while it is being asked", async () => {
    const near = [
      { lat: 1.001, lon: 2.001 },
      { lat: 1.002, lon: 2.002 },
    ];
    const one = renderHook(() => panel.usePlaceNames(near));
    const other = renderHook(() => panel.usePlaceNames(near));
    await waitFor(() =>
      expect(near.map(one.result.current)).toEqual(["Port Lockroy", "Port Lockroy"]),
    );
    await waitFor(() => expect(other.result.current({ lat: 1, lon: 2 })).toBe("Port Lockroy"));
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("/places/near?lat=1.0000&lon=2.0000");
  });

  test("one that can't be asked reads as degrees, and is asked again", async () => {
    fail = true;
    expect(await named({ lat: 1, lon: 2 })).toBe("1.00°N 2.00°E");
    fail = false;
    expect(await named({ lat: 1, lon: 2 })).toBe("Port Lockroy");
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
    const { result } = renderHook(() => panel.usePlaceNames(points));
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
    let later = true;
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      return Response.json({
        name: later ? { country: "Antarctica", later: true } : { location: "Neko Harbor" },
      });
    });
    const p = { lat: -64.84, lon: -62.53 };
    expect(await named(p)).toBe("Antarctica");
    later = false;
    expect(await named(p)).toBe("Neko Harbor");
    // Its own name is kept.
    expect(await named(p)).toBe("Neko Harbor");
    expect(asked).toHaveLength(2);
  });

  test("the hook gives degrees until a name is known", async () => {
    const points = [{ lat: 5, lon: 6 }];
    const { result, rerender } = renderHook(() => panel.usePlaceNames(points));
    expect(result.current({ lat: 5, lon: 6 })).toBe("5.00°N 6.00°E");
    await waitFor(() => expect(result.current({ lat: 5, lon: 6 })).toBe("Port Lockroy"));
    // Drawn again with nothing new, it is the same function: what was worked out from it holds.
    const was = result.current;
    rerender();
    expect(result.current).toBe(was);
    renderHook(() => panel.usePlaceNames([]));
    expect(asked).toHaveLength(1);
  });
});
