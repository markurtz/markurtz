// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The hosts' upkeep against a stand-in server: checking, cleaning up and filling in, each
// previewed and then run.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { HostDrawer } from "../../../src/page/Cloud.tsx";
import { type Call, fakeBrowser, type Routes, show, tidyPage } from "../../helpers/page.ts";

const ANT = "studio/albums/antarctica";

let routes: Routes;
let calls: Call[];
let tell: ReturnType<typeof vi.fn<(toast: { text: string }) => void>>;

beforeEach(() => {
  routes = {
    "POST /hosts/check": () => [
      200,
      {
        id: "c5",
        title: "Check the host",
        check: {
          host: "R2",
          checked: 3,
          missing: [{ path: ANT, name: "a.jpg", keys: ["k"] }],
          strays: ["old/x.webp"],
          unknown: "no git here",
          deleted: 0,
        },
      },
    ],
    "POST /hosts/clean": () => [
      200,
      {
        id: "c6",
        title: "Clean up",
        cleaned: { host: "R2", old: [], unknown: "no git", deleted: 0 },
      },
    ],
    "POST /hosts/fill": () => [
      200,
      { id: "c7", title: "Fill in", filled: { items: [{ path: ANT, added: ["01 a.jpg: pin"] }] } },
    ],
  };
  for (const id of ["c5", "c6", "c7"])
    routes[`POST /cloud/${id}/run`] = () => [200, { title: id, done: {} }];
  calls = fakeBrowser(routes);
  tell = vi.fn<(toast: { text: string }) => void>();
});

afterEach(tidyPage);

const button = (name: string | RegExp): HTMLElement => screen.getByRole("button", { name });

const ran = (id: string): Call | undefined => calls.find((c) => c.path === `/cloud/${id}/run`);

describe("the hosts", { tags: ["smoke"] }, () => {
  test("are checked, cleaned up and filled in", async () => {
    show(createElement(HostDrawer, { onClose: vi.fn<() => void>(), onTell: tell }));
    fireEvent.click(await screen.findByRole("button", { name: "Check the host" }));
    expect(await screen.findByText("3 items on R2: 1 files missing, 1 strays.")).toBeTruthy();
    expect(screen.getByText("no git here")).toBeTruthy();
    expect(screen.getByText(`${ANT}: a.jpg`)).toBeTruthy();
    fireEvent.click(button("Done"));
    await waitFor(() => expect(ran("c5")).toBeTruthy());

    fireEvent.click(button("Clean up"));
    expect(await screen.findByText("Nothing to clean up.")).toBeTruthy();
    fireEvent.click(button("Cancel"));
    routes["POST /hosts/clean"] = () => [
      200,
      { id: "c6", title: "Clean up", cleaned: { host: "R2", old: ["a", "b"], deleted: 0 } },
    ];
    fireEvent.click(button("Clean up"));
    fireEvent.click(await screen.findByRole("button", { name: "Delete 2 copies" }));
    await waitFor(() => expect(ran("c6")).toBeTruthy());

    fireEvent.click(button("Fill in records"));
    expect(await screen.findByText(`${ANT} 01 a.jpg: pin`)).toBeTruthy();
    fireEvent.click(button("Fill them in"));
    await waitFor(() => expect(ran("c7")).toBeTruthy());
    routes["POST /hosts/fill"] = () => [200, { id: "c7", title: "Fill in", filled: { items: [] } }];
    fireEvent.click(button("Fill in records"));
    expect(
      await screen.findByText("Every record has its previews, pins and licenses."),
    ).toBeTruthy();
    routes["POST /hosts/check"] = () => [
      200,
      {
        id: "c5",
        title: "Check",
        check: { host: "R2", checked: 1, missing: [], strays: ["s"], deleted: 0 },
      },
    ];
    fireEvent.click(button("Cancel"));
    fireEvent.click(button("Check the host"));
    expect(await screen.findByRole("button", { name: "Delete 1 strays" })).toBeTruthy();
  });
});
