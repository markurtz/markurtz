// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The album overview, with nothing selected: what needs attention with its fixes, what to review,
// the album's file notes, and what the pictures hold, each row selecting its pictures.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { Picture } from "../../../../src/app/albums/types.ts";
import type { Change } from "../../../../src/page/api.ts";
import { setChange } from "../../../../src/page/changes/model.ts";
import { ANT, TRIP_MEDIA } from "../../../helpers/page.ts";
import { open, pressed, read, tile, useWindow, win } from "../../../helpers/window.ts";

useWindow();

const [A, B] = TRIP_MEDIA.pictures as [Picture, Picture];

/** The overview. */
const panel = (): HTMLElement => screen.getByRole("region", { name: "Album overview" });

/** A part of the overview by its heading. */
const part = (title: string): HTMLElement =>
  within(panel()).getByRole("heading", { name: title }).closest("section") as HTMLElement;

/** A row of Needs attention by its name. */
const row = (name: string): HTMLElement =>
  within(part("Needs attention")).getByText(name).closest("li") as HTMLElement;

/** The selection's panel. */
const selected = (): HTMLElement => screen.getByRole("complementary", { name: "Selected" });

describe("the album overview", { tags: ["smoke"] }, () => {
  test("shows with nothing selected; a row selects its pictures, Shift adds another's", async () => {
    await open();
    expect(within(panel()).getByText(/^7 pictures\. Click a row/)).toBeTruthy();
    // Where the pictures in view are, whether the album takes them, and what Sync does.
    const states = within(within(panel()).getByLabelText("Picture states"));
    expect(states.getByText("Location").nextElementSibling?.textContent).toMatch(/Mac and site/);
    expect(states.getByText("Sync").nextElementSibling?.textContent).toMatch(/Up to date/);
    fireEvent.click(within(row("Missing capture time")).getByRole("button", { name: /^Missing/ }));
    expect(pressed()).toEqual(["f.jpg"]);
    expect(screen.queryByRole("region", { name: "Album overview" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    const day = within(part("In this album")).getByText("Day").closest("details") as HTMLElement;
    fireEvent.click(within(day).getByRole("button", { name: /^No time/ }));
    expect(pressed()).toEqual(["f.jpg"]);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    const place = within(part("In this album")).getByText("Place").closest("details");
    fireEvent.click(within(place as HTMLElement).getByRole("button", { name: /^Ushuaia/ }));
    fireEvent.click(within(selected()).getByRole("button", { name: "Change place" }));
    await screen.findByRole("dialog", { name: /^Place for/ });
  });

  test("needs attention counts each kind, duplicates and what is wrong with the files", async () => {
    win.routes["GET /history/moved"] = () => [200, { lines: ["/pics/old: skip-only file"] }];
    await open();
    expect(within(row("Missing alt text")).getByText(/^\d+$/)).toBeTruthy();
    expect(within(row("Duplicates")).getByText("1")).toBeTruthy();
    await waitFor(() => expect(read("/history/moved")).toBe(1));
    const notes = within(panel()).getByRole("list", { name: "About the album's files" });
    expect(
      await within(notes).findByText("Couldn't carry over /pics/old: skip-only file"),
    ).toBeTruthy();
    for (const line of [
      "Drive not connected: trip",
      "Can't be read: e.jpg: an export with no original",
      "g.jpg and h.jpg may be one picture",
    ])
      expect(within(notes).getByText(line)).toBeTruthy();
    fireEvent.click(within(row("Duplicates")).getByRole("button", { name: /^Duplicates/ }));
    expect(pressed()).toEqual(["c.jpg"]);
  });

  test("a fix selects its pictures and opens the editor that fixes them", async () => {
    win.routes["GET /albums/media"] = () => [
      200,
      {
        ...TRIP_MEDIA,
        pictures: [
          { ...B, facts: { ...B.facts, who: ["Ben"] } },
          ...TRIP_MEDIA.pictures.slice(2),
          A,
        ],
      },
    ];
    const store = await open();
    fireEvent.click(within(row("Missing alt text")).getByRole("button", { name: "Write" }));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(selected()).getByRole("textbox", { name: "Alt text" }),
      ),
    );
    const many = store.get().selected.size;
    expect(many).toBeGreaterThan(1);
    // In the selection, a row on every picture selected can't narrow it; one on some can.
    const needs = within(selected()).getByRole("list", { name: "Needs attention" });
    const alt = within(needs).getByText("Missing alt text").closest("li") as HTMLElement;
    expect(
      (within(alt).getByRole("button", { name: /^Missing/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(within(alt).getByText(`${many} of ${many}`)).toBeTruthy();
    // Writing the alt text clears the row before anything is saved.
    const box = within(selected()).getByRole("textbox", { name: "Alt text" });
    fireEvent.change(box, { target: { value: "Ice" } });
    fireEvent.blur(box);
    expect(within(selected()).queryByText("Missing alt text")).toBeNull();
    // The fix asked again focuses again; the place and time fixes open their editors.
    act(() => store.clear());
    fireEvent.click(within(row("Missing release")).getByRole("button", { name: "Set release" }));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(selected()).getByRole("combobox", { name: "Release" }),
      ),
    );
    act(() => store.clear());
    fireEvent.click(within(row("Missing place")).getByRole("button", { name: "Set place" }));
    fireEvent.click(
      within(await screen.findByRole("dialog", { name: /^Place for/ })).getByRole("button", {
        name: "Close",
      }),
    );
    act(() => store.clear());
    fireEvent.click(within(row("Missing capture time")).getByRole("button", { name: "Set time" }));
    fireEvent.click(
      within(await screen.findByRole("dialog", { name: /^Time for/ })).getByRole("button", {
        name: "Close",
      }),
    );
    // Once the selection is cleared, a new one by hand opens no editor.
    act(() => store.clear());
    fireEvent.click(tile("a.jpg"));
    await within(selected()).findByRole("heading", { name: "Tags" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("to review: the unsaved edits and suggestions, and Save all edits", async () => {
    const edit = setChange([A], "alt", "A seal") as Change;
    const suggestion = setChange([B], "town", "Ushuaia", {
      source: "suggestion",
      reason: "your location history",
    }) as Change;
    const away = {
      ...(setChange([A], "title", "T") as Change),
      id: "away",
      album: "studio/albums/iceland",
    };
    const store = await open();
    const review = within(part("To review"));
    expect(review.getByText("No unsaved edits or suggestions.")).toBeTruthy();
    act(() => {
      store.addChange(edit);
      store.addChange(suggestion);
      store.addChange(away);
    });
    expect(review.getByText("Also saves 1 edit in other albums.")).toBeTruthy();
    expect(review.getByRole("button", { name: "Save all edits…" })).toBeTruthy();
    fireEvent.click(review.getByRole("button", { name: /^Suggestions/ }));
    expect(pressed()).toEqual(["b.jpg"]);
    // The selection lists the suggestion, where it came from, to accept or dismiss.
    const listed = within(selected()).getByRole("list", { name: "Suggestions" });
    expect(within(listed).getByText("Place: Ushuaia")).toBeTruthy();
    expect(within(listed).getByText("From your location history")).toBeTruthy();
    fireEvent.click(within(listed).getByRole("button", { name: "Dismiss" }));
    expect(store.get().changes.map((c) => c.id)).toEqual([edit.id, "away"]);
    act(() => store.clear());
    fireEvent.click(within(part("To review")).getByRole("button", { name: /^Unsaved edits/ }));
    expect(pressed()).toEqual(["a.jpg"]);
    act(() => store.clear());
    act(() => store.addChange({ ...edit, id: "two", targets: [...edit.targets] }));
    expect(within(part("To review")).getByText("Also saves 1 edit in other albums.")).toBeTruthy();
    act(() => store.addChange({ ...away, id: "away2" }));
    expect(within(part("To review")).getByText("Also saves 2 edits in other albums.")).toBeTruthy();
  });

  test("with nothing that needs attention, says so; a long list shows all on asking", async () => {
    const pictures = structuredClone(TRIP_MEDIA.pictures) as Picture[];
    for (const [i, p] of pictures.entries()) {
      Object.assign(p.facts, {
        taken: "2024-12-28 09:00:00",
        zone: "-03:00",
        town: "Ushuaia",
        lat: 1,
        lon: 2,
        alt: "Ice",
        release: "unlimited",
        who: [`Crew|P${i}`],
      });
      if (p.stack)
        Object.assign(p.stack, { standings: [{ to: ANT, status: "ready" }], alone: undefined });
    }
    win.routes["GET /albums/media"] = () => [
      200,
      { ...TRIP_MEDIA, pictures, duplicates: [], offline: [], problems: [], unsure: [] },
    ];
    const store = await open();
    expect(within(panel()).getByText("Nothing shown needs attention.")).toBeTruthy();
    const who = within(part("In this album")).getByText("Who").closest("details") as HTMLElement;
    expect(within(who).getAllByRole("listitem")).toHaveLength(6);
    fireEvent.click(within(who).getByRole("button", { name: "Show all 7" }));
    expect(within(who).getAllByRole("listitem")).toHaveLength(7);
    fireEvent.click(within(who).getByRole("button", { name: "Show fewer" }));
    expect(within(who).getAllByRole("listitem")).toHaveLength(6);
    fireEvent.click(within(who).getByRole("button", { name: /^P0/ }), { shiftKey: true });
    expect(store.get().selected.size).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    act(() => store.setFilter({ words: "a.jpg" }));
    expect(within(panel()).getByText(/^1 of 7 shown/)).toBeTruthy();
  });

  test("no album open: says so, with no counts and no Save all edits", async () => {
    const away = {
      ...(setChange([A], "title", "T") as Change),
      id: "away",
      album: "studio/albums/iceland",
    };
    const store = await open(null);
    act(() => store.addChange(away));
    expect(within(panel()).getByText("No album open.")).toBeTruthy();
    expect(within(panel()).queryByText(/Click a row/)).toBeNull();
    expect(within(panel()).queryByRole("button", { name: "Save all edits…" })).toBeNull();
  });

  test("one picture in the album reads as one", async () => {
    win.routes["GET /albums/media"] = () => [
      200,
      { ...TRIP_MEDIA, pictures: TRIP_MEDIA.pictures.slice(0, 1) },
    ];
    await open();
    expect(within(panel()).getByText(/^1 picture\. Click a row/)).toBeTruthy();
  });
});
