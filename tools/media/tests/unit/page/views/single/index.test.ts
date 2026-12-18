// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// One picture alone, with the pictures before and after it.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { ANT } from "../../../../helpers/page.ts";
import { open, tile, useWindow } from "../../../../helpers/window.ts";

useWindow();

describe("one picture", { tags: ["smoke"] }, () => {
  test("steps to the pictures before and after, and stops at the first", async () => {
    await open();
    fireEvent.doubleClick(tile("b.jpg"));
    const single = document.querySelector(".single") as HTMLElement;
    expect(within(single).getByText("b.jpg")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "The picture after" }));
    expect(within(single).getByText("c.jpg")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "The picture before" }));
    fireEvent.click(screen.getByRole("button", { name: "The picture before" }));
    expect(within(single).getByText("a.jpg")).toBeTruthy();
    expect(screen.getByRole("button", { name: "The picture before" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  test("single shows nothing with nothing shown, and the last picture has no after", async () => {
    const store = await open();
    store.setView("single");
    store.focus(`${ANT}#9`);
    store.setSide("now");
    // On the site now: the pictures not sent yet aren't there.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "The picture after" })).toBeTruthy(),
    );
    expect(screen.getByRole("button", { name: "The picture after" })).toHaveProperty(
      "disabled",
      true,
    );
    act(() => store.setFilter({ words: "nothing has this" }));
    expect(document.querySelector(".single")).toBeNull();
  });
});
