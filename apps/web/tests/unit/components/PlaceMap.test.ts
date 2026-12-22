// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A small still map of a few places: their countries tinted, a dot each, a route line in order.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

const map = async (props: Record<string, unknown> = {}): Promise<SVGElement | null> =>
  (await mountSample("PlaceMap.astro", props)).querySelector("svg");

describe("PlaceMap", { tags: ["sanity"] }, () => {
  test("a route: a dot per place, a line through them, the places named for screen readers", async () => {
    const svg = (await map()) as SVGElement;
    expect(svg.getAttribute("role")).toBe("img");
    expect(svg.getAttribute("aria-label")).toBe("Ushuaia → Port Lockroy");
    expect(svg.querySelectorAll(".pmap-dot")).toHaveLength(2);
    expect(svg.querySelector(".pmap-route")?.getAttribute("points")?.split(" ")).toHaveLength(2);
    expect(svg.querySelector(".smap-c--on")).not.toBeNull();
  });

  test("no route line without route; a place with no pin draws nothing", async () => {
    expect((await map({ route: false }))?.querySelector(".pmap-route")).toBeNull();
    expect(await map({ places: [{ name: "Nowhere" }] })).toBeNull();
  });
});
