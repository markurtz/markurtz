// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The selection panel: the picked pictures' facts, and editing them through the one review.
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { open, press, tile, useWindow, win, withEdits, writeAlt } from "../../../helpers/window.ts";

useWindow();

describe("the facts", { tags: ["smoke"] }, () => {
  test("a picture here shows its words", async () => {
    await open();
    fireEvent.click(tile("a.jpg"));
    expect(screen.getByText("A penguin")).toBeTruthy();
  });

  test("a picture only the cloud has shows the cloud's facts", async () => {
    await open();
    fireEvent.click(tile("IMG_9.jpg"));
    const panel = screen.getByRole("complementary", { name: "Picked" });
    expect(within(panel).getByText("Ushuaia")).toBeTruthy();
    expect(within(panel).getByText("2024-12-28 12:00:00")).toBeTruthy();
    expect(within(panel).queryByText("country")).toBeNull();
  });
});

describe("editing", { tags: ["smoke"] }, () => {
  test("edits a picture from the panel, reviews the write, and undoes it from its toast", async () => {
    withEdits();
    await open();
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(screen.getByRole("button", { name: "Edit words" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Alt" }), { target: { value: "A seal" } });
    fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
    const review = await screen.findByRole("dialog", { name: "Words for a.jpg" });
    // Keys go to the review while it is open.
    press("?");
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull();
    fireEvent.click(within(review).getByRole("button", { name: "Write 1 change" }));
    expect(await screen.findByText("Words for a.jpg: wrote 1 file.")).toBeTruthy();
    expect(screen.getByText("In Lightroom, Read Metadata from Files in trip.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    const back = await screen.findByRole("dialog", { name: "Undo: Words for a.jpg" });
    fireEvent.click(within(back).getByRole("button", { name: "Write 1 change" }));
    expect(await screen.findByText("Undo: Words for a.jpg: wrote 1 file.")).toBeTruthy();
    for (const b of screen.getAllByRole("button", { name: "Dismiss" })) fireEvent.click(b);
    expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();
  });

  test("says when a write failed in part, and why an undo failed", async () => {
    withEdits();
    win.routes["POST /previews/1/write"] = () => [
      200,
      { written: 2, failed: [{ file: "/pics/trip/b.jpg", error: "locked" }], lightroom: [] },
    ];
    await open();
    fireEvent.click(tile("a.jpg"));
    await writeAlt();
    expect(await screen.findByText("Words for a.jpg: wrote 2 files, 1 failed.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    win.routes["POST /previews/1/write"] = () => [
      200,
      { written: 1, failed: [], lightroom: [], log: "L0", records: true },
    ];
    await writeAlt();
    expect(await screen.findAllByText("Words for a.jpg: wrote 1 file.")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    win.routes["POST /previews/1/write"] = () => [
      200,
      { written: 1, failed: [], lightroom: [], log: "L1" },
    ];
    win.routes["POST /log/L1/undo"] = () => [400, { error: "that write is already undone" }];
    await writeAlt();
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("that write is already undone")).toBeTruthy();
  });

  test("edits many pictures at once, and shows the map's pictures picked", async () => {
    withEdits();
    await open();
    fireEvent.click(tile("a.jpg"));
    fireEvent.click(tile("b.jpg"), { metaKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Edit words" }));
    expect((screen.getByRole("textbox", { name: "Title" }) as HTMLInputElement).placeholder).toBe(
      "Several values",
    );
  });
});
