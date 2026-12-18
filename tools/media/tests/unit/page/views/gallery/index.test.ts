// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The gallery: the album's pictures by day, with their marks.
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { open, pressed, tile, useWindow } from "../../../../helpers/window.ts";

useWindow();

describe("the gallery", { tags: ["smoke"] }, () => {
  test("shows the pictures by day with their marks; a day's heading picks its day", async () => {
    const store = await open();
    expect(screen.getByRole("heading", { name: /No time/ })).toBeTruthy();
    expect(tile("IMG_9.jpg").querySelector("img")?.style.backgroundImage).toContain("data:");
    expect(within(tile("b.jpg")).getByText("Changed")).toBeTruthy();
    expect(within(tile("d.jpg")).getByText("New")).toBeTruthy();
    // A day's heading picks its day.
    fireEvent.click(document.querySelector(".day h2 button") as HTMLElement);
    expect(pressed()).toEqual(["a.jpg", "b.jpg", "c.jpg", "IMG_9.jpg"]);
    // Double clicking a tile opens it alone.
    fireEvent.doubleClick(tile("b.jpg"));
    expect(store.get().view).toBe("single");
  });
});
