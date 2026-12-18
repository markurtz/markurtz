// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The table: one row a picture, and a row's click picks it.
import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { ANT } from "../../../../helpers/page.ts";
import { open, useWindow } from "../../../../helpers/window.ts";

useWindow();

describe("the table", { tags: ["smoke"] }, () => {
  test("lists the pictures, their places and where they are; a click picks one", async () => {
    const store = await open();
    act(() => store.setView("table"));
    const table = screen.getByRole("table");
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(8);
    fireEvent.click(within(table).getByText("IMG_9.jpg"));
    expect(store.get().selected).toEqual(new Set([`${ANT}#9`]));
    expect(within(table).getByText("Ushuaia")).toBeTruthy();
    expect(within(table).getAllByText("Cloud only")).toHaveLength(1);
  });
});
