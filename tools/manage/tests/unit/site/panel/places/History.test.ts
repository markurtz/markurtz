// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Settings' Location history over a stand-in tool: each file with its dates or why it can't be
// read, chosen with the Mac's picker or pasted elsewhere, replaced and removed, each change
// written to the settings at once.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { freed } from "../../../../helpers/press.ts";
import { LocationHistory } from "../../../../../src/site/panel/places/History.tsx";

/** What the stand-in tool holds and answers. */
interface Tool {
  timeline: string[];
  picker: boolean;
  picked?: string;
  fail: Set<string>;
}
let tool: Tool;

beforeEach(() => {
  tool = {
    timeline: ["/h/Timeline.json", "/old/Timeline.json", "/h/bad.gpx"],
    picker: true,
    fail: new Set(),
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = url.replace("/_manage/api", "");
    const at = `${init?.method ?? "GET"} ${path}`;
    if (tool.fail.has(at)) return Response.json({ error: `${at} refused` }, { status: 400 });
    switch (at) {
      case "GET /timeline":
        return Response.json({
          picker: tool.picker,
          files: tool.timeline.map((p) => {
            const name = p.slice(p.lastIndexOf("/") + 1);
            return p.endsWith("bad.gpx")
              ? { path: p, name, problem: "it isn't GPX" }
              : {
                  path: p,
                  name,
                  points: p.startsWith("/old") ? 1 : 1200,
                  from: Date.UTC(2019, 2, 3),
                  to: p.startsWith("/old") ? Date.UTC(2019, 2, 9) : Date.UTC(2026, 11, 1),
                };
          }),
        });
      case "POST /timeline/pick":
        return Response.json(tool.picked ? { path: tool.picked } : {});
      case "GET /local":
        return Response.json({ local: { albums: {}, timeline: tool.timeline }, stamp: "s" });
      case "PUT /local":
        tool.timeline = (
          JSON.parse(String(init?.body)) as { local: { timeline: string[] } }
        ).local.timeline;
        return Response.json({ ok: true });
      default:
        return Response.json({ error: `no ${at}` }, { status: 404 });
    }
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Location history", { tags: ["smoke"] }, () => {
  test("lists each file with its dates, or why it can't be read", async () => {
    render(createElement(LocationHistory));
    expect(screen.getByText("Reading the files…")).toBeTruthy();
    const list = await screen.findByRole("list", { name: "Location history files" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      "Timeline.json (h)Mar 2019 to Dec 2026 · 1,200 pointsReplace…Remove",
      "Timeline.json (old)Mar 2019 · 1 pointReplace…Remove",
      "bad.gpxCan't be read: it isn't GPXReplace…Remove",
    ]);
  });

  test("a file chosen joins the list, or takes the place of one; the picker closed changes nothing", async () => {
    render(createElement(LocationHistory));
    fireEvent.click(await freed(await screen.findByRole("button", { name: "Add another file…" })));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Add another file…" })).toHaveProperty(
        "disabled",
        false,
      ),
    );
    expect(tool.timeline).toHaveLength(3);
    tool.picked = "/h/new.gpx";
    fireEvent.click(await freed(screen.getByRole("button", { name: "Add another file…" })));
    await waitFor(() => expect(tool.timeline).toContain("/h/new.gpx"));
    // Busy until the list is read again: its buttons come back with the new file's row.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Add another file…" })).toHaveProperty(
        "disabled",
        false,
      ),
    );
    expect(screen.getByRole("button", { name: "Replace new.gpx" })).toBeTruthy();
    tool.picked = "/h/Timeline.json";
    fireEvent.click(await freed(await screen.findByRole("button", { name: "Replace bad.gpx" })));
    await waitFor(() =>
      expect(tool.timeline).toEqual(["/h/Timeline.json", "/old/Timeline.json", "/h/new.gpx"]),
    );
    fireEvent.click(
      await freed(await screen.findByRole("button", { name: "Remove Timeline.json (old)" })),
    );
    await waitFor(() => expect(tool.timeline).toEqual(["/h/Timeline.json", "/h/new.gpx"]));
    tool.fail.add("PUT /local");
    fireEvent.click(await freed(await screen.findByRole("button", { name: "Remove new.gpx" })));
    expect((await screen.findByRole("alert")).textContent).toBe("PUT /local refused");
  });

  test("with none, the picker is the first thing to do", async () => {
    tool.timeline = [];
    tool.picked = "/h/Timeline.json";
    render(createElement(LocationHistory));
    expect(await screen.findByText("No files yet.")).toBeTruthy();
    fireEvent.click(await freed(screen.getByRole("button", { name: "Choose a file…" })));
    await waitFor(() => expect(tool.timeline).toEqual(["/h/Timeline.json"]));
  });

  test("off a Mac, a path is pasted", async () => {
    tool.picker = false;
    render(createElement(LocationHistory));
    const box = await screen.findByRole("textbox", { name: "File path" });
    expect(screen.queryByRole("button", { name: /Replace/ })).toBeNull();
    const add = screen.getByRole("button", { name: "Add file" }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.submit(box.closest("form") as HTMLFormElement);
    expect(tool.timeline).toHaveLength(3);
    fireEvent.change(box, { target: { value: " /h/more.json " } });
    fireEvent.click(await freed(add));
    await waitFor(() => expect(tool.timeline.at(-1)).toBe("/h/more.json"));
    await waitFor(() => expect((box as HTMLInputElement).value).toBe(""));
  });

  test("two files of one name say their folders, a bare name with none", async () => {
    tool.timeline = ["/h/Timeline.json", "Timeline.json"];
    render(createElement(LocationHistory));
    expect(await screen.findByText("Timeline.json (h)")).toBeTruthy();
    expect(screen.getByText("Timeline.json (/)")).toBeTruthy();
  });

  test("answers that come after it closes are let go", async () => {
    const view = render(createElement(LocationHistory));
    fireEvent.click(await freed(await screen.findByRole("button", { name: "Remove bad.gpx" })));
    view.unmount();
    await waitFor(() => expect(tool.timeline).toHaveLength(2));
    tool.fail.add("GET /timeline");
    const failing = render(createElement(LocationHistory));
    failing.unmount();
    tool.fail.add("PUT /local");
    tool.fail.delete("GET /timeline");
    const refused = render(createElement(LocationHistory));
    fireEvent.click(
      await freed(await screen.findByRole("button", { name: "Remove Timeline.json (old)" })),
    );
    refused.unmount();
    await new Promise((r) => setTimeout(r, 20));
    expect(tool.timeline).toHaveLength(2);
  });

  test("says why the files can't be listed", async () => {
    tool.fail.add("GET /timeline");
    render(createElement(LocationHistory));
    expect((await screen.findByRole("alert")).textContent).toBe("GET /timeline refused");
    expect(screen.queryByText("Reading the files…")).toBeNull();
  });
});
