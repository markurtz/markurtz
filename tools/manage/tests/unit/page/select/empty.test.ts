// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Before there are pictures: no album open, an album with no folder (Add a folder), and one whose
// folders have nothing it takes.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { Local } from "../../../../src/app/albums/local.ts";
import { albumColumnRoutes } from "../../../helpers/albums.ts";
import { ANT, BENCH, TRIP_ALBUM, TRIP_MEDIA } from "../../../helpers/page.ts";
import { open, useWindow, win } from "../../../helpers/window.ts";

useWindow();

describe("empty", { tags: ["smoke"] }, () => {
  test("no album open: choose one", async () => {
    await open(null);
    expect((await screen.findAllByText("No album open.")).length).toBe(3);
  });

  test("an album with no folder: Add a folder, from the Mac's picker", async () => {
    albumColumnRoutes(win.routes);
    const puts: Local[] = [];
    win.routes["PUT /local"] = ({ body }) => {
      puts.push((body as { local: Local }).local);
      return [200, { local: (body as { local: Local }).local, stamp: "s2" }];
    };
    win.routes["POST /pick-folders"] = () => [200, { paths: [] }];
    await open(BENCH);
    const add = await screen.findByRole("button", { name: "Add a folder…" });
    await waitFor(() => expect(add).toHaveProperty("disabled", false));
    // Nothing picked: nothing written.
    fireEvent.click(add);
    await waitFor(() => expect(win.calls.some((c) => c.path === "/pick-folders")).toBe(true));
    expect(puts).toHaveLength(0);
    win.routes["POST /pick-folders"] = () => [200, { paths: ["/pics/bench"] }];
    fireEvent.click(add);
    expect(await screen.findByText("Added bench to Bench")).toBeTruthy();
    expect(puts[0]?.albums[BENCH]).toEqual([{ path: "/pics/bench", skip: [] }]);
    win.routes["POST /pick-folders"] = () => [200, { paths: ["/a", "/b"] }];
    win.routes["PUT /local"] = () => [400, { error: "the settings changed" }];
    fireEvent.click(add);
    expect(await screen.findByText("Not added: the settings changed")).toBeTruthy();
  });

  test("an album whose folders have nothing it takes says so", async () => {
    win.routes["GET /albums/media"] = () => [200, { ...TRIP_MEDIA, pictures: [] }];
    await open(ANT, false);
    expect(await screen.findByText(/folders have no included pictures/)).toBeTruthy();
    expect(TRIP_ALBUM.attached.length).toBeGreaterThan(0);
  });
});
