// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// In view: what the shown pictures hold, each count picking its pictures.
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { open, pressed, useWindow } from "../../../helpers/window.ts";

useWindow();

describe("in view", { tags: ["smoke"] }, () => {
  test("shows with nothing picked, and picks every picture of one kind", async () => {
    await open();
    const shown = screen.getByRole("region", { name: "In view" });
    expect(within(shown).getByText("7")).toBeTruthy();
    fireEvent.click(within(shown).getByRole("button", { name: /^Local only/ }));
    expect(pressed()).toEqual(["c.jpg", "d.jpg", "e.jpg", "f.jpg"]);
    expect(screen.queryByRole("region", { name: "In view" })).toBeNull();
  });
});
