// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The Tools menu: each tool in its drawer.
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { TRIP_MEDIA } from "../../../helpers/page.ts";
import {
  menu,
  open,
  press,
  pressed,
  tile,
  useWindow,
  win,
  withEdits,
} from "../../../helpers/window.ts";

useWindow();

describe("tools", { tags: ["smoke"] }, () => {
  test("the menu opens each tool in a drawer; Tags finds a tag", async () => {
    withEdits();
    win.routes["GET /faces"] = () => [200, []];
    win.routes["GET /hosts"] = () => [200, []];
    win.routes["GET /sheets"] = () => [200, []];
    const store = await open();
    fireEvent.click(within(menu()).getByRole("menuitem", { name: "Tags" }));
    const tags = screen.getByRole("dialog", { name: "Tags" });
    const details = tags.querySelector("details") as HTMLDetailsElement;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    fireEvent.click(await within(tags).findByRole("button", { name: "1" }));
    expect(store.get().filter.words).toBe("penguin");
    // While a drawer is open, Esc is the drawer's: it doesn't also clear the selection.
    fireEvent.click(tile("a.jpg"));
    press("Escape");
    expect(pressed()).toEqual(["a.jpg"]);
    fireEvent.click(within(tags).getByRole("button", { name: "Close" }));
    press("Escape");
    expect(pressed()).toEqual([]);
    for (const name of ["Faces", "Sheets", "Hosts"]) {
      fireEvent.click(within(menu()).getByRole("menuitem", { name }));
      const drawer = screen.getByRole("dialog", { name: new RegExp(name, "i") });
      fireEvent.click(within(drawer).getAllByRole("button", { name: "Close" })[0] as HTMLElement);
      expect(screen.queryByRole("dialog", { name: new RegExp(name, "i") })).toBeNull();
    }
    // Tools close the menu again; a second press closes it unused.
    menu();
    fireEvent.click(screen.getByRole("button", { name: "Tools" }));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  test("Sheets waits for a folder here", async () => {
    win.routes["GET /albums/one"] = () => [
      200,
      {
        ...TRIP_MEDIA,
        title: "Lee",
        kind: "gallery",
        draft: true,
        count: 0,
        attached: [],
        id: "studio/clients/lee",
      },
    ];
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Tools" }));
    expect(screen.getByRole("menuitem", { name: "Sheets" })).toHaveProperty("disabled", true);
    expect(screen.getByText("Gallery · Draft · 0")).toBeTruthy();
  });
});
