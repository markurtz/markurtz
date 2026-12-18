// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Picking pictures: clicks, the selection bar, and the filters.
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { count, open, pressed, tile, useWindow } from "../../../helpers/window.ts";

useWindow();

describe("picking", { tags: ["smoke"] }, () => {
  test("with clicks: one, toggled, a range; the bar counts and clears", async () => {
    await open();
    fireEvent.click(tile("a.jpg"));
    expect(pressed()).toEqual(["a.jpg"]);
    expect(screen.queryByRole("toolbar", { name: "Selection" })).toBeNull();
    fireEvent.click(tile("c.jpg"), { metaKey: true });
    expect(pressed()).toEqual(["a.jpg", "c.jpg"]);
    fireEvent.click(tile("c.jpg"), { ctrlKey: true });
    expect(pressed()).toEqual(["a.jpg"]);
    fireEvent.click(tile("d.jpg"), { shiftKey: true });
    // A range runs from the last picture picked or toggled.
    expect(pressed()).toEqual(["a.jpg", "c.jpg", "IMG_9.jpg", "d.jpg"]);
    const bar = screen.getByRole("toolbar", { name: "Selection" });
    expect(within(bar).getByText("4 selected")).toBeTruthy();
    fireEvent.click(within(bar).getByRole("button", { name: "Clear" }));
    expect(pressed()).toEqual([]);
  });
});

describe("filters", { tags: ["smoke"] }, () => {
  test("by words, status and missing alt text", async () => {
    await open();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search" }), {
      target: { value: "Ushuaia" },
    });
    expect(count()).toBe("1 of 7");
    fireEvent.change(screen.getByRole("searchbox", { name: "Search" }), {
      target: { value: "" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Status" }), {
      target: { value: "local" },
    });
    expect(count()).toBe("4 of 7");
    fireEvent.change(screen.getByRole("combobox", { name: "Status" }), {
      target: { value: "" },
    });
    const noAlt = screen.getByRole("button", { name: "No alt text" });
    fireEvent.click(noAlt);
    expect(count()).toBe("5 of 7");
    expect(noAlt.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(noAlt);
    expect(count()).toBe("7");
  });
});
