// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The map view: the album's pictures with local files go to the map, and a pin picks.
import { fireEvent, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { MapView } from "../../../../../src/page/views/map/index.tsx";
import {
  albumRoutes,
  ANT,
  fakeBrowser,
  showWith,
  testStore,
  tidyPage,
} from "../../../../helpers/page.ts";

vi.mock("../../../../../src/page/MapView.tsx", () => ({
  MapView: (props: {
    readonly folder: string;
    readonly stacks: readonly { id: string }[];
    readonly onPick: (id: string, how: "one") => void;
  }) =>
    createElement(
      "button",
      { type: "button", onClick: () => props.onPick(props.stacks[0]?.id ?? "", "one") },
      `${props.folder}: ${props.stacks.length}`,
    ),
}));

afterEach(tidyPage);

describe("the map view", { tags: ["smoke"] }, () => {
  test("shows the pictures with files here, and a pin picks one", async () => {
    fakeBrowser(albumRoutes());
    const store = testStore(ANT);
    showWith(store, createElement(MapView));
    fireEvent.click(await screen.findByRole("button", { name: `${ANT}: 6` }));
    expect(store.get().selected).toEqual(new Set(["/pics/trip/a.jpg"]));
  });

  test("with no album open, has no folder", () => {
    fakeBrowser(albumRoutes());
    showWith(testStore(), createElement(MapView));
    expect(screen.getByRole("button", { name: ": 0" })).toBeTruthy();
  });
});
