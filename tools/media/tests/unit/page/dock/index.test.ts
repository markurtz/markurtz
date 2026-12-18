// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The dock: changes, warnings, jobs and history, each opening its drawer.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { ANT, change, FakeEvents, job } from "../../../helpers/page.ts";
import { open, read, undoPreview, useWindow, win, withEdits } from "../../../helpers/window.ts";

useWindow();

describe("the dock", { tags: ["smoke"] }, () => {
  test("counts changes, warnings, jobs and history, each opening its drawer", async () => {
    const store = await open();
    act(() => store.addChange(change("c1")));
    const dock = document.querySelector(".dock") as HTMLElement;
    const changes = within(dock).getByRole("button", { name: /^Changes/ });
    expect(changes.textContent).toBe("Changes1");
    fireEvent.click(changes);
    const drawer = screen.getByRole("region", { name: "Changes" });
    expect(within(drawer).getByText("Who: add Ana")).toBeTruthy();
    fireEvent.click(within(drawer).getByRole("button", { name: "Drop" }));
    expect(store.get().changes).toEqual([]);
    fireEvent.click(changes);
    expect(screen.queryByRole("region", { name: "Changes" })).toBeNull();

    const warnings = within(dock).getByRole("button", { name: /^Warnings/ });
    expect(warnings.textContent).toBe("Warnings5");
    fireEvent.click(warnings);
    const listed = screen.getByRole("region", { name: "Warnings" });
    for (const w of [
      "/drive/trip isn't there: is its drive plugged in?",
      "e.jpg: an export with no original",
      `gone.jpg: ${ANT} has it, no folder here does`,
      "g.jpg and h.jpg may be one picture",
      "z.jpg, c.jpg: the same pixels",
    ])
      expect(within(listed).getByText(w)).toBeTruthy();

    fireEvent.click(within(dock).getByRole("button", { name: /^Jobs/ }));
    expect(screen.getByText("Nothing running.")).toBeTruthy();
    act(() => {
      FakeEvents.tell({ type: "job", job: job(1, "running", "a.jpg") });
      FakeEvents.tell({ type: "job", job: job(2, "failed", "no exiftool") });
    });
    expect(within(dock).getByRole("button", { name: /^Jobs/ }).textContent).toBe("Jobs1");
    expect(screen.getByText("1 of 2 · a.jpg")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Stop" })[0] as HTMLElement);
    await waitFor(() => expect(read("/jobs/1/stop")).toBe(1));
  });

  test("shows the history, and previews an undo from it", async () => {
    withEdits();
    win.routes["GET /log"] = () => [
      200,
      [{ id: "L2", at: "2026-12-17T21:05:00.000Z", title: "Tags for a.jpg", files: 1 }],
    ];
    win.routes["POST /log/L2/undo"] = () => [200, undoPreview("U2", "Undo: Tags for a.jpg")];
    await open();
    const dock = document.querySelector(".dock") as HTMLElement;
    fireEvent.click(within(dock).getByRole("button", { name: "History" }));
    const drawer = await screen.findByRole("dialog", { name: "History" });
    fireEvent.click(await within(drawer).findByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("dialog", { name: "Undo: Tags for a.jpg" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "History" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(within(dock).getByRole("button", { name: /^Jobs/ }));
    const jobs = screen.getByRole("region", { name: "Jobs" });
    fireEvent.click(within(jobs).getByRole("button", { name: "History" }));
    const again = await screen.findByRole("dialog", { name: "History" });
    fireEvent.click(within(again).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "History" })).toBeNull();
  });
});
