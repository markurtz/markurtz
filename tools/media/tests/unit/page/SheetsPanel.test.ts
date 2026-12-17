// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Sheets: the folder downloaded as CSV or YAML, and an edited sheet applied back as a preview.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Previewed } from "../../../src/page/api.ts";
import { SheetsPanel } from "../../../src/page/SheetsPanel.tsx";
import { type Call, fakeBrowser, type Routes, show, tidyPage } from "../../helpers/page.ts";

afterEach(tidyPage);

const open = (routes: Routes) => {
  const calls: Call[] = fakeBrowser(routes);
  const previews: Previewed[] = [];
  const saved: { name: string; href: string }[] = [];
  const revoked: string[] = [];
  // A download's address is let go a minute later: hold that timer to run it here.
  const later: (() => void)[] = [];
  const wait = globalThis.setTimeout;
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((run: () => void, ms?: number) => {
    if (ms !== 60_000) return wait(run, ms);
    later.push(run);
    return undefined;
  }) as typeof setTimeout);
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push({ name: this.download, href: this.href });
  });
  vi.stubGlobal(
    "URL",
    Object.assign(URL, {
      createObjectURL: () => "blob:sheet",
      revokeObjectURL: (url: string) => revoked.push(url),
    }),
  );
  show(
    createElement(SheetsPanel, {
      folder: "/pics/trip",
      onPreview: (p: Previewed) => previews.push(p),
    }),
  );
  return { calls, previews, saved, revoked, later };
};

describe("sheets", { tags: ["smoke"] }, () => {
  test("downloads the folder as a sheet, and applies one back as a preview", async () => {
    const { calls, previews, saved, revoked, later } = open({
      "POST /sheets": () => [200, { text: "file\na.jpg\n", rows: 1, skipped: [] }],
      "POST /sheets/apply": ({ body }) => [
        200,
        { id: "1", title: `Sheet ${(body as { name: string }).name}` },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    await waitFor(() => expect(saved).toEqual([{ name: "trip.csv", href: "blob:sheet" }]));
    expect(revoked).toEqual([]);
    for (const run of later) run();
    expect(revoked).toEqual(["blob:sheet"]);
    fireEvent.click(screen.getByRole("button", { name: "Download YAML" }));
    await waitFor(() => expect(saved.at(-1)?.name).toBe("trip.yaml"));
    expect(calls.at(-1)?.body).toEqual({ folder: "/pics/trip", format: "yaml" });
    const input = screen.getByLabelText("Apply a sheet…") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["file\na.jpg\n"], "trip.csv")] } });
    await waitFor(() => expect(previews).toHaveLength(1));
    expect(calls.at(-1)?.body).toEqual({
      folder: "/pics/trip",
      name: "trip.csv",
      text: "file\na.jpg\n",
    });
    // Choosing nothing does nothing.
    fireEvent.change(input, { target: { files: [] } });
    expect(calls.filter((c) => c.path === "/sheets/apply")).toHaveLength(1);
  });

  test("says why a sheet couldn't be made", async () => {
    const held: { answer?: (reply: [number, unknown]) => void } = {};
    open({ "POST /sheets": () => new Promise((done) => (held.answer = done)) });
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(await screen.findByText("Making the sheet…")).toBeTruthy();
    held.answer?.([400, { error: "no pictures here" }]);
    expect(await screen.findByText("no pictures here")).toBeTruthy();
  });
});
