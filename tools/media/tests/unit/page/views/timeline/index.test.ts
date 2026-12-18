// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The timeline view: the album's pictures with local files, a lane per camera; a dot picks.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test } from "vitest";
import { TimelineView } from "../../../../../src/page/views/timeline/index.tsx";
import {
  albumRoutes,
  ANT,
  fakeBrowser,
  showWith,
  testStore,
  tidyPage,
} from "../../../../helpers/page.ts";

afterEach(tidyPage);

describe("the timeline view", { tags: ["smoke"] }, () => {
  test("lays the pictures out by camera, and a dot picks", async () => {
    fakeBrowser(albumRoutes());
    const store = testStore(ANT);
    showWith(store, createElement(TimelineView));
    const lane = await screen.findByRole("region", { name: "Unknown camera" });
    await waitFor(() =>
      expect(within(lane).getAllByRole("button", { pressed: false }).length).toBeGreaterThan(0),
    );
    fireEvent.click(within(lane).getAllByRole("button", { pressed: false })[0] as HTMLElement);
    expect(store.get().selected.size).toBe(1);
  });
});
