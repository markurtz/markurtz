// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The album column: the drop-down that picks an album, the album's details, and its folded rail.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { ANT } from "../../../helpers/page.ts";
import { count, open, press, tile, useWindow, win } from "../../../helpers/window.ts";

useWindow();

describe("the album", { tags: ["smoke"] }, () => {
  test("asks for an album first, and picks one from the drop-down by section", async () => {
    const store = await open(null);
    expect(screen.getByText("Pick an album.")).toBeTruthy();
    expect(screen.getByText("markurtz media")).toBeTruthy();
    const picker = screen.getByRole("region", { name: "Albums" });
    expect(await within(picker).findByRole("heading", { name: "Albums" })).toBeTruthy();
    expect(within(picker).getByRole("heading", { name: "Client galleries" })).toBeTruthy();
    expect(within(picker).getByRole("heading", { name: "Local only" })).toBeTruthy();
    expect(within(picker).getByTitle("Needs you")).toBeTruthy();
    // The search box leaves the albums whose name or path has the words.
    fireEvent.change(within(picker).getByRole("searchbox"), { target: { value: "clients/" } });
    expect(within(picker).queryByRole("heading", { name: "Albums" })).toBeNull();
    fireEvent.change(within(picker).getByRole("searchbox"), { target: { value: "" } });
    fireEvent.click(within(picker).getByRole("button", { name: /^Antarctica/ }));
    expect(store.get().album).toBe(ANT);
    expect(screen.queryByRole("region", { name: "Albums" })).toBeNull();
    await waitFor(() => tile("a.jpg"));
    expect(win.calls.find((c) => c.path === "/albums/media")?.query).toEqual({ id: ANT });
  });

  test("shows the album: its cover, kind, status counts and folders", async () => {
    const store = await open();
    const column = screen.getByRole("navigation", { name: "Album" });
    expect(within(column).getByRole("button", { name: "Antarctica" })).toBeTruthy();
    expect(within(column).getByText("Album · Live · 4")).toBeTruthy();
    expect(column.querySelector(".album-cover")?.getAttribute("src")).toBe(
      `/api/albums/thumb?album=${encodeURIComponent(ANT)}&entry=1`,
    );
    // A cover the cloud can't show is hidden, not shown broken.
    fireEvent.error(column.querySelector(".album-cover") as HTMLElement);
    expect((column.querySelector(".album-cover") as HTMLImageElement).hidden).toBe(true);
    expect(within(column).getByText("Offline")).toBeTruthy();
    expect(within(column).getByText("Connected")).toBeTruthy();
    fireEvent.click(within(column).getByRole("button", { name: /^Public/ }));
    expect(store.get().filter.status).toBe("public");
    expect(count()).toBe("2 of 7");
    // The drop-down opens again from the album's name, and closes.
    fireEvent.click(within(column).getByRole("button", { name: "Antarctica" }));
    expect(screen.getByRole("region", { name: "Albums" })).toBeTruthy();
    fireEvent.click(within(column).getByRole("button", { name: "Antarctica" }));
    expect(screen.queryByRole("region", { name: "Albums" })).toBeNull();
  });

  test("says when the albums can't be listed", async () => {
    win.routes["GET /albums"] = () => [500, { error: "no records" }];
    await open(null);
    expect(await screen.findByText("no records")).toBeTruthy();
  });

  test("says which albums can't be read, beside the ones that can", async () => {
    win.routes["GET /albums"] = () => [
      200,
      { albums: [], problems: ["/pics/x: its gallery.json can't be read (bad)"] },
    ];
    await open(null);
    expect(await screen.findByText("/pics/x: its gallery.json can't be read (bad)")).toBeTruthy();
  });

  test("a loose folder goes by its folder's name", async () => {
    await open("/pics/loose");
    expect(await screen.findByRole("button", { name: "loose" })).toBeTruthy();
  });

  test("folded, the rail shows the cover and how many pictures need you", async () => {
    await open();
    press("[");
    const cover = document.querySelector(".album-rail img") as HTMLImageElement;
    expect(cover.getAttribute("alt")).toBe("Antarctica");
    expect(document.querySelector(".album-rail .attention")?.textContent).toBe("1");
    fireEvent.error(cover);
    expect(cover.hidden).toBe(true);
  });
});
