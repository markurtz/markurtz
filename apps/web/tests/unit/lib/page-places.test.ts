// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
import { describe, expect, test } from "vitest";
import type { PageItem } from "../../../src/lib/page-items";
import { blockPlaces } from "../../../src/lib/page-places";

const item = (id: number, town: string, taken?: string): PageItem =>
  ({ id, key: `p/${id}`, w: 3, h: 2, place: { town, country: "Japan" }, taken }) as PageItem;

const layout = { sections: [] } as unknown as Parameters<typeof blockPlaces>[1];
const block = { type: "place", places: "page" } as Parameters<typeof blockPlaces>[0];

describe("a place block's places", { tags: ["regression"] }, () => {
  test("towns come in the order of the clock where each photo was taken", () => {
    // Written three ways: with seconds, without them, and with an offset.
    const names = blockPlaces(block, layout, [
      item(1, "Kyoto", "2026-01-01T10:00:30"),
      item(2, "Tokyo", "2026-01-01T10:00Z"),
      item(3, "Osaka", "2026-01-01T09:59:59+09:00"),
      item(4, "Nara"),
      item(5, "Tokyo", "2026-01-01T11:00:00"),
    ]).map((p) => p.name);
    expect(names).toEqual(["Osaka", "Tokyo", "Kyoto", "Nara"]);
  });
});
