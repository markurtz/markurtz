// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// In view: what needs a look and what the shown pictures hold, each line picking its pictures.
import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../../src/app/albums/types.ts";
import { ANT, TRIP_MEDIA } from "../../../helpers/page.ts";
import { open, pressed, useWindow, win } from "../../../helpers/window.ts";

useWindow();

/** In view. */
const panel = (): HTMLElement => screen.getByRole("region", { name: "In view" });

/** A part of In view by its heading. */
const part = (title: string): HTMLElement =>
  within(panel()).getByRole("heading", { name: title }).closest("section") as HTMLElement;

describe("in view", { tags: ["smoke"] }, () => {
  test("shows with nothing picked; a line picks its pictures, Shift adds another's", async () => {
    await open();
    expect(within(panel()).getByText(/^7 pictures, none picked/)).toBeTruthy();
    fireEvent.click(within(part("Needs you")).getByRole("button", { name: /^No time/ }));
    expect(pressed()).toEqual(["f.jpg"]);
    expect(screen.queryByRole("region", { name: "In view" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    fireEvent.click(within(part("Where")).getByRole("button", { name: /^Cloud only/ }));
    expect(pressed()).toEqual(["IMG_9.jpg"]);
  });

  test("with nothing that needs a look, says so; a long part shows all on asking", async () => {
    const pictures = structuredClone(TRIP_MEDIA.pictures) as Picture[];
    for (const [i, p] of pictures.entries()) {
      Object.assign(p.facts, {
        taken: "2024-12-28 09:00:00",
        town: "Ushuaia",
        alt: "Ice",
        who: [`Crew|P${i}`],
      });
      if (p.stack)
        Object.assign(p.stack, { standings: [{ to: ANT, status: "ready" }], alone: undefined });
    }
    win.routes["GET /albums/media"] = () => [200, { ...TRIP_MEDIA, pictures }];
    const store = await open();
    expect(within(panel()).getByText("Nothing in view needs you.")).toBeTruthy();
    const who = part("Who");
    expect(within(who).getAllByRole("listitem")).toHaveLength(6);
    fireEvent.click(within(who).getByRole("button", { name: "Show all 7" }));
    expect(within(who).getAllByRole("listitem")).toHaveLength(7);
    fireEvent.click(within(who).getByRole("button", { name: "Show fewer" }));
    expect(within(who).getAllByRole("listitem")).toHaveLength(6);
    fireEvent.click(within(who).getByRole("button", { name: /^P0/ }));
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    act(() => store.setFilter({ words: "a.jpg" }));
    expect(within(panel()).getByText(/^1 picture, none picked/)).toBeTruthy();
  });

  test("Shift adds to what is picked", async () => {
    const store = await open();
    act(() => store.select(["/pics/trip/a.jpg"]));
    act(() => store.clear());
    fireEvent.click(within(part("Where")).getByRole("button", { name: /^Cloud only/ }), {
      shiftKey: true,
    });
    expect(pressed()).toEqual(["IMG_9.jpg"]);
  });
});
