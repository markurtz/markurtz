// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A write's review: each field's change, the guesses to accept, then what it wrote, with Undo.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Previewed, Written } from "../../../src/page/api.ts";
import { Review } from "../../../src/page/Review.tsx";
import { type Call, fakeBrowser, type Routes, show, tidyPage } from "../../helpers/page.ts";

afterEach(tidyPage);

/** A fixer's preview of two pictures. */
const FIX: Previewed = {
  id: "7",
  title: "Places for 2 pictures",
  choose: true,
  changes: [
    { file: "/pics/trip/b.jpg", field: "town", from: "", to: "Ushuaia", key: "b town" },
    { file: "/pics/trip/b.jpg", field: "lat", from: "", to: "-54.8", key: "b lat" },
    { file: "/pics/trip/c.jpg", field: "zone", from: "-03:00", to: "", key: "c zone" },
  ],
  guesses: [
    { file: "/pics/trip/b.jpg", facts: ["town"], reason: "near a.jpg", round: 2 },
    { file: "/pics/trip/c.jpg", facts: ["zone"], reason: "from its place" },
  ],
  gaps: [{ file: "/pics/trip/e.jpg", facts: ["town", "zone"] }],
  conflicts: [{ file: "/pics/trip/f.jpg", fact: "zone", values: ["+01:00", "+02:00"] }],
  rounds: 2,
  skipped: ["/pics/trip/notes.txt"],
  records: { files: 1, items: ["studio/albums/antarctica"] },
};

/** What a write did. */
const WROTE: Written = {
  written: 2,
  failed: [{ file: "/pics/trip/c.jpg", error: "locked" }],
  lightroom: ["/pics/trip"],
  log: "L1",
};

const open = (preview: Previewed, routes: Routes = {}) => {
  const calls: Call[] = fakeBrowser(routes);
  const onClose = vi.fn<() => void>();
  show(createElement(Review, { preview, onClose }));
  return { calls, onClose };
};

describe("review", { tags: ["smoke"] }, () => {
  test("lets guesses be accepted one by one, writes them, and undoes the write", async () => {
    const { calls, onClose } = open(FIX, {
      "POST /previews/7/write": () => [200, WROTE],
      "POST /log/L1/undo": () => [200, { written: 2, failed: [], lightroom: [] }],
    });
    expect(screen.getByRole("dialog", { name: "Places for 2 pictures" })).toBeTruthy();
    expect(screen.getByText("Round 2: near a.jpg")).toBeTruthy();
    expect(screen.getByText("from its place")).toBeTruthy();
    expect(
      screen.getByText("f.jpg: zone kept going +01:00, then +02:00, so it stays."),
    ).toBeTruthy();
    expect(screen.getByText("e.jpg still has no town, zone.")).toBeTruthy();
    expect(screen.getByText("Records too: studio/albums/antarctica.")).toBeTruthy();
    expect(screen.getByText("Left alone: notes.txt.")).toBeTruthy();
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toHaveLength(3);
    for (const box of boxes) fireEvent.click(box);
    expect((screen.getByRole("button", { name: "Write" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.click(boxes[0] as HTMLElement);
    fireEvent.click(boxes[2] as HTMLElement);
    fireEvent.click(boxes[2] as HTMLElement);
    fireEvent.click(boxes[2] as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: "Write" }));
    expect(await screen.findByText("Wrote 2 files.")).toBeTruthy();
    expect(calls.at(-1)?.body).toEqual({ accept: ["b town", "c zone"] });
    expect(screen.getByText("c.jpg: locked")).toBeTruthy();
    expect(screen.getByText("/pics/trip")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Undone.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalled();
  });

  test("writes an edit whole, and says why a write failed", async () => {
    const { calls, onClose } = open(
      {
        ...FIX,
        choose: false,
        guesses: [],
        gaps: [],
        conflicts: [],
        skipped: [],
        records: { files: 0, items: [] },
      },
      {
        "POST /previews/7/write": () => [400, { error: "that preview is gone: preview it again" }],
      },
    );
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Write" }));
    expect(await screen.findByText("that preview is gone: preview it again")).toBeTruthy();
    expect(calls.at(-1)?.body).toEqual({});
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
  });

  test("with nothing to change, or nothing to undo", async () => {
    const { records: _records, ...rest } = FIX;
    open({ ...rest, changes: [], choose: false });
    expect(screen.getByText("Nothing would change.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Write" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    tidyPage();
    open(
      { ...rest, choose: false },
      {
        "POST /previews/7/write": () => [200, { written: 1, failed: [], lightroom: [] }],
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "Write" }));
    await waitFor(() => screen.getByText("Wrote 1 file."));
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });
});
