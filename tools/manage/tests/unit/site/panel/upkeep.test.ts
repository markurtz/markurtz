// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Settings' Writes go to and Storage over a stand-in tool: Production or Dev, and each upkeep job
// looked at first, run only on its confirm, and waiting with Dev on.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Storage, WritesTo } from "../../../../src/site/panel/upkeep.tsx";

/** What the stand-in tool holds and answers. */
interface Tool {
  dev: boolean;
  check: unknown;
  cleaned: unknown;
  filled: unknown;
  fail: Set<string>;
  ran: string[];
  calls: string[];
  /** Held, a write or a run waits for it. */
  hold?: Promise<void>;
}
let tool: Tool;

beforeEach(() => {
  tool = {
    dev: false,
    check: {
      host: "local (/m)",
      checked: 2,
      missing: [{ path: "studio/albums/antarctica", name: "IMG_1.jpg" }],
      strays: ["a/old.webp"],
    },
    cleaned: { old: ["a/1.webp", "a/2.webp"] },
    filled: { items: [{ path: "studio/albums/antarctica", added: ["blur 1", "pin"] }] },
    fail: new Set(),
    ran: [],
    calls: [],
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = url.replace("/_manage/api", "");
    const at = `${init?.method ?? "GET"} ${path}`;
    tool.calls.push(at);
    if (init?.method !== undefined && init.method !== "GET" && !at.includes("/hosts/"))
      await tool.hold;
    if (tool.fail.has(at)) return Response.json({ error: `${at} refused` }, { status: 400 });
    switch (at) {
      case "GET /mode":
        return Response.json({ dev: tool.dev });
      case "PUT /dev":
        tool.dev = (JSON.parse(String(init?.body)) as { dev: boolean }).dev;
        return Response.json({ dev: tool.dev });
      case "POST /hosts/check":
        return Response.json({ id: "k1", check: tool.check });
      case "POST /hosts/clean":
        return Response.json({ id: "k2", cleaned: tool.cleaned });
      case "POST /hosts/fill":
        return Response.json({ id: "k3", filled: tool.filled });
      default: {
        const run = /^POST \/previews\/(\w+)\/run$/.exec(at);
        if (run) {
          tool.ran.push(run[1] as string);
          return Response.json({ ok: true });
        }
        return Response.json({ error: `no ${at}` }, { status: 404 });
      }
    }
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** One action's part of Storage, by its heading. */
const part = (name: string): HTMLElement =>
  screen.getByRole("heading", { name }).closest("section") as HTMLElement;

/** Whether a button can be pressed now: the mode is read, and nothing it started is running. */
const ready = (button: HTMLElement): boolean =>
  !(button as HTMLButtonElement).disabled && !button.hasAttribute("aria-disabled");

describe("Writes go to", { tags: ["smoke"] }, () => {
  test("shows where writes go and changes it", async () => {
    render(createElement(WritesTo));
    const production = screen.getByRole("radio", { name: "Production" });
    await waitFor(() => expect((production as HTMLInputElement).checked).toBe(true));
    fireEvent.click(screen.getByRole("radio", { name: "Dev" }));
    await waitFor(() =>
      expect((screen.getByRole("radio", { name: "Dev" }) as HTMLInputElement).checked).toBe(true),
    );
    expect(tool.dev).toBe(true);
    // A second choice made while the first is on its way is not sent over it.
    const held = Promise.withResolvers<void>();
    tool.hold = held.promise;
    fireEvent.click(production);
    fireEvent.click(production);
    held.resolve();
    await waitFor(() => expect((production as HTMLInputElement).checked).toBe(true));
    expect(tool.calls.filter((c) => c === "PUT /dev")).toHaveLength(2);
    fireEvent.click(screen.getByRole("radio", { name: "Dev" }));
    await waitFor(() => expect(tool.dev).toBe(true));
    tool.fail.add("PUT /dev");
    fireEvent.click(production);
    expect((await screen.findByRole("alert")).textContent).toContain("PUT /dev refused");
    expect((screen.getByRole("radio", { name: "Dev" }) as HTMLInputElement).checked).toBe(true);
  });

  test("says when the mode can't be read, and waits", async () => {
    tool.fail.add("GET /mode");
    render(createElement(WritesTo));
    expect((await screen.findByRole("alert")).textContent).toContain("GET /mode refused");
    expect(
      (
        screen.getByRole("group", { name: "Writes go to" }) as
          | HTMLButtonElement
          | HTMLFieldSetElement
      ).disabled,
    ).toBe(true);
  });

  test("an answer after it is gone is let be", async () => {
    const { unmount } = render(createElement(WritesTo));
    unmount();
    tool.fail.add("GET /mode");
    const again = render(createElement(WritesTo));
    again.unmount();
    await waitFor(() => expect(tool.calls.filter((c) => c === "GET /mode")).toHaveLength(2));
  });
});

describe("Storage", { tags: ["smoke"] }, () => {
  test("Verify uploads lists what is missing and left over, and deletes only on confirm", async () => {
    render(createElement(Storage));
    const verify = part("Verify uploads");
    const look = within(verify).getByRole("button", { name: "Look" });
    await waitFor(() => expect(ready(look)).toBe(true));
    fireEvent.click(look);
    const found = await within(verify).findByRole("group", { name: "Verify uploads" });
    // The sheet is drawn a turn before its step ends: its buttons wait for that.
    await waitFor(() => expect(ready(look)).toBe(true));
    expect(found.textContent).toContain(
      "Checked 2 items on local (/m): 1 file missing, 1 leftover file.",
    );
    expect(within(found).getByRole("list", { name: "Missing" }).textContent).toContain(
      "studio/albums/antarctica: IMG_1.jpg",
    );
    expect(within(found).getByRole("list", { name: "Leftover files" }).textContent).toContain(
      "a/old.webp",
    );
    expect(found.textContent).toContain("It can't be undone.");
    expect(tool.ran).toEqual([]);
    // Keep them leaves the host as it is, and so does Escape.
    fireEvent.keyDown(within(found).getByRole("button", { name: "Keep them" }), { key: "Escape" });
    await waitFor(() => expect(within(verify).queryByRole("group")).toBeNull());
    expect(tool.ran).toEqual([]);
    fireEvent.click(look);
    const del = await within(verify).findByRole("button", { name: "Delete 1 leftover file" });
    // The sheet is drawn a turn before its step ends: its buttons wait for that.
    await waitFor(() => expect(ready(look)).toBe(true));
    expect(del.getAttribute("data-danger")).toBe("true");
    fireEvent.click(del);
    expect(await within(verify).findByText("Leftover files deleted.")).toBeTruthy();
    // The sheet is drawn a turn before its step ends: its buttons wait for that.
    await waitFor(() => expect(ready(look)).toBe(true));
    expect(tool.ran).toEqual(["k1"]);
    expect(within(verify).queryByRole("group")).toBeNull();
  });

  test("Verify uploads keeps leftovers it can't tell are unused, and says why", async () => {
    tool.check = {
      host: "r2 (media)",
      checked: 1,
      missing: [],
      strays: ["a/x.webp"],
      unknown: "this clone has no origin/main; fetch main",
    };
    render(createElement(Storage));
    const verify = part("Verify uploads");
    const look = within(verify).getByRole("button", { name: "Look" });
    await waitFor(() => expect(ready(look)).toBe(true));
    fireEvent.click(look);
    const found = await within(verify).findByRole("group", { name: "Verify uploads" });
    // The sheet is drawn a turn before its step ends: its buttons wait for that.
    await waitFor(() => expect(ready(look)).toBe(true));
    expect(found.textContent).toContain("Checked 1 item on r2 (media): 0 files missing");
    expect(found.textContent).toContain("this clone has no origin/main");
    expect(within(found).queryByRole("list", { name: "Missing" })).toBeNull();
    expect(within(found).queryByRole("button", { name: /^Delete/ })).toBeNull();
    fireEvent.click(within(found).getByRole("button", { name: "Close" }));
    expect(within(verify).queryByRole("group")).toBeNull();
  });

  test("Delete old copies counts them, and with none offers nothing to run", async () => {
    render(createElement(Storage));
    const clean = part("Delete old copies");
    const look = within(clean).getByRole("button", { name: "Look" });
    await waitFor(() => expect(ready(look)).toBe(true));
    fireEvent.click(look);
    expect(
      await within(clean).findByText("2 old copies unused for 30 days. Deleting can't be undone."),
    ).toBeTruthy();
    // The sheet is drawn a turn before its step ends: its buttons wait for that.
    await waitFor(() => expect(ready(look)).toBe(true));
    fireEvent.click(within(clean).getByRole("button", { name: "Delete 2 copies" }));
    expect(await within(clean).findByText("Old copies deleted.")).toBeTruthy();
    // The sheet is drawn a turn before its step ends: its buttons wait for that.
    await waitFor(() => expect(ready(look)).toBe(true));
    expect(tool.ran).toEqual(["k2"]);
    tool.cleaned = { old: [], unknown: "git lists no release tags here" };
    fireEvent.click(look);
    expect(await within(clean).findByText("No old copies to delete.")).toBeTruthy();
    // The sheet is drawn a turn before its step ends: its buttons wait for that.
    await waitFor(() => expect(ready(look)).toBe(true));
    expect(within(clean).getByText("git lists no release tags here")).toBeTruthy();
    expect(within(clean).queryByRole("button", { name: /^Delete/ })).toBeNull();
    tool.cleaned = { old: ["a/1.webp"] };
    fireEvent.click(look);
    expect(await within(clean).findByRole("button", { name: "Delete 1 copy" })).toBeTruthy();
    // The sheet is drawn a turn before its step ends: its buttons wait for that.
    await waitFor(() => expect(ready(look)).toBe(true));
  });

  test("Repair site data lists what it adds, or that nothing needs it", async () => {
    render(createElement(Storage));
    const fill = part("Repair site data");
    const look = within(fill).getByRole("button", { name: "Look" });
    await waitFor(() => expect(ready(look)).toBe(true));
    fireEvent.click(look);
    const list = await within(fill).findByRole("list", { name: "To add" });
    expect(list.textContent).toContain("studio/albums/antarctica: blur 1");
    expect(list.textContent).toContain("studio/albums/antarctica: pin");
    const repair = within(fill).getByRole("button", { name: "Repair 2 items" });
    expect(repair.hasAttribute("data-danger")).toBe(false);
    await waitFor(() => expect(ready(repair)).toBe(true));
    fireEvent.click(repair);
    expect(await within(fill).findByText("Site data fixed.")).toBeTruthy();
    expect(tool.ran).toEqual(["k3"]);
    tool.filled = { items: [] };
    await waitFor(() => expect(ready(look)).toBe(true));
    fireEvent.click(look);
    expect(await within(fill).findByText("Nothing to repair.")).toBeTruthy();
  });

  test("says when a look or a run is refused", async () => {
    tool.fail.add("POST /hosts/fill");
    render(createElement(Storage));
    const fill = part("Repair site data");
    const look = within(fill).getByRole("button", { name: "Look" });
    await waitFor(() => expect(ready(look)).toBe(true));
    fireEvent.click(look);
    expect((await within(fill).findByRole("alert")).textContent).toContain(
      "POST /hosts/fill refused",
    );
    tool.fail.add("POST /previews/k2/run");
    const clean = part("Delete old copies");
    fireEvent.click(within(clean).getByRole("button", { name: "Look" }));
    const sure = await within(clean).findByRole("button", { name: "Delete 2 copies" });
    // The sheet is drawn a turn before its step ends: its buttons wait for that.
    await waitFor(() => expect(ready(sure)).toBe(true));
    fireEvent.click(sure);
    await waitFor(() => expect(ready(look)).toBe(true));
    expect((await within(clean).findByRole("alert")).textContent).toContain(
      "POST /previews/k2/run refused",
    );
    // The sheet is drawn a turn before its step ends: its buttons wait for that.
    await waitFor(() => expect(ready(look)).toBe(true));
    // What it found stays, to try again.
    expect(
      (within(clean).getByRole("button", { name: "Delete 2 copies" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  test("says when where writes go can't be read, which is why nothing can be looked at", async () => {
    tool.fail.add("GET /mode");
    render(createElement(Storage));
    expect((await screen.findByRole("alert")).textContent).toContain("GET /mode refused");
    for (const b of screen.getAllByRole("button", { name: "Look" })) expect(ready(b)).toBe(false);
  });

  test("what a look found can't be put away while its run is on its way", async () => {
    render(createElement(Storage));
    const clean = part("Delete old copies");
    const look = within(clean).getByRole("button", { name: "Look" });
    await waitFor(() => expect(ready(look)).toBe(true));
    fireEvent.click(look);
    const run = await within(clean).findByRole("button", { name: "Delete 2 copies" });
    // The sheet is drawn a turn before its step ends: its buttons wait for that.
    await waitFor(() => expect(ready(look)).toBe(true));
    const held = Promise.withResolvers<void>();
    tool.hold = held.promise;
    fireEvent.click(run);
    const keep = within(clean).getByRole("button", { name: "Keep them" });
    await waitFor(() => expect(keep.getAttribute("aria-disabled")).toBe("true"));
    fireEvent.click(keep);
    expect(within(clean).getByRole("button", { name: "Delete 2 copies" })).toBeTruthy();
    held.resolve();
    await waitFor(() =>
      expect(within(clean).queryByRole("button", { name: "Keep them" })).toBeNull(),
    );
  });

  test("with Dev on, every job waits: the public storage has no dev copy", async () => {
    tool.dev = true;
    render(createElement(Storage));
    expect(
      await screen.findByText("Production only. Switch to Production to use these."),
    ).toBeTruthy();
    for (const b of screen.getAllByRole("button", { name: "Look" }))
      expect((b as HTMLButtonElement | HTMLFieldSetElement).disabled).toBe(true);
  });
});
