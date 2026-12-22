// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Each picture's shape: the cloud's size, else its thumbnail's once loaded, else 3:2.
import { act, renderHook } from "@testing-library/react";
import type { SyntheticEvent } from "react";
import { afterEach, describe, expect, test } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import {
  forgetRatios,
  ratioOf,
  USUAL,
  useRatios,
} from "../../../../../src/page/views/gallery/ratios.ts";
import { cloudPicture, picture, TRIP } from "../../../../helpers/page.ts";

afterEach(forgetRatios);

/** A thumbnail of a size, in a tile of an id (none for no tile). */
const thumb = (width: number, height: number, id?: string): SyntheticEvent => {
  const img = document.createElement("img");
  Object.defineProperty(img, "naturalWidth", { value: width });
  Object.defineProperty(img, "naturalHeight", { value: height });
  const tile = document.createElement("button");
  if (id !== undefined) tile.dataset["id"] = id;
  tile.append(img);
  return { target: img } as unknown as SyntheticEvent;
};

describe("shapes", { tags: ["sanity"] }, () => {
  test("the cloud's size first, then a thumbnail's, then the usual", () => {
    const local = picture(TRIP.stacks[0] as NonNullable<Picture["stack"]>, "local");
    expect(ratioOf(cloudPicture(9), new Map())).toBeCloseTo(1600 / 1067);
    expect(ratioOf(local, new Map([[local.id, 0.5]]))).toBe(0.5);
    expect(ratioOf(local, new Map())).toBe(USUAL);
  });

  test("a thumbnail's shape is noted once, kept, and only a real change notes it again", () => {
    const { result } = renderHook(() => useRatios((id) => id !== "sized"));
    const [, onLoad] = result.current;
    act(() => onLoad(thumb(400, 300, "p")));
    const first = result.current[0];
    expect(first.get("p")).toBeCloseTo(4 / 3);
    // The same shape again, a thumbnail not loaded, one in no tile, one with a size already, and
    // no picture change nothing.
    act(() => {
      onLoad(thumb(400, 300, "p"));
      onLoad(thumb(0, 0, "q"));
      onLoad(thumb(10, 10));
      onLoad(thumb(10, 20, "sized"));
      onLoad({ target: document.createElement("div") } as unknown as SyntheticEvent);
    });
    expect(result.current[0]).toBe(first);
    // A gallery drawn again starts from what was seen.
    expect(renderHook(() => useRatios(() => true)).result.current[0].get("p")).toBeCloseTo(4 / 3);
  });
});
