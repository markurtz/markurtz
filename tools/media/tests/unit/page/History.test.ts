// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The history drawer: every write by day, what was undone, and Undo, which previews.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { History } from "../../../src/page/History.tsx";
import { fakeBrowser, type Routes, show, tidyPage } from "../../helpers/page.ts";

afterEach(tidyPage);

const open = (routes: Routes) => {
  fakeBrowser(routes);
  const onPreview = vi.fn<(p: unknown) => void>();
  const onClose = vi.fn<() => void>();
  show(createElement(History, { onPreview, onClose }));
  return { onPreview, onClose };
};

describe("the history", { tags: ["smoke"] }, () => {
  test("lists writes by day, what was undone, and what only the tags undo", async () => {
    const { onPreview, onClose } = open({
      "GET /log": () => [
        200,
        [
          {
            id: "L3",
            at: "2026-12-17T21:10:00.000Z",
            title: "Rename what|a",
            files: 3,
            records: true,
          },
          { id: "L2", at: "2026-12-17T21:05:00.000Z", title: "Tags for a.jpg", files: 1 },
          {
            id: "L1",
            at: "2026-12-16T20:05:00.000Z",
            title: "Words for a.jpg",
            files: 2,
            undoneBy: "L0",
          },
        ],
      ],
      "POST /log/L2/undo": () => [200, { id: "U2" }],
    });
    expect(screen.getByText("Reading the history…")).toBeTruthy();
    expect(await screen.findByText("Tags for a.jpg")).toBeTruthy();
    expect(screen.getByText(/2 files · undone/)).toBeTruthy();
    expect(screen.getByText(/1 file$/)).toBeTruthy();
    expect(screen.getByText(/3 files · changed the records too, so no undo here/)).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(onPreview).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });

  test("says when there is nothing yet, or the history can't be read", async () => {
    open({ "GET /log": () => [200, []] });
    expect(await screen.findByText("No changes yet")).toBeTruthy();
    tidyPage();
    open({ "GET /log": () => [500, { error: "the log is broken" }] });
    expect(await screen.findByText("the log is broken")).toBeTruthy();
  });

  test("says why an undo can't be previewed", async () => {
    open({
      "GET /log": () => [
        200,
        [{ id: "L2", at: "2026-12-17T21:05:00.000Z", title: "Tags", files: 1 }],
      ],
      "POST /log/L2/undo": () => [400, { error: "Tags was undone already" }],
    });
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Tags was undone already")).toBeTruthy();
  });
});
