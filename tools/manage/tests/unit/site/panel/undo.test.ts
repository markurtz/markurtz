// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Undo of a picture edit in a page's History, over a stand-in tool: the album's writes listed
// among the page's own lines, each Undo a look first and a write second, a write to files or one
// on the site; one already undone, or one that can't be, says so.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { HistoryEntry } from "../../../../src/app/cloud-edit/routes.ts";
import type { PageView } from "../../../../src/site/panel/api.ts";
import { addLive } from "../../../../src/site/panel/live.tsx";
import { screenOf, type ToolProps } from "../../../../src/site/panel/registry.ts";
import { factWords } from "../../../../src/site/panel/words.ts";

const ALBUM = "studio/albums/drake";

/** An entry of the album's history. */
const entry = (id: string, more: Partial<HistoryEntry> = {}): HistoryEntry =>
  ({
    id,
    at: "2026-12-23T03:00:00Z",
    title: `Edit ${id}`,
    files: 1,
    kind: "files",
    fields: ["alt"],
    undoable: true,
    ...more,
  }) as HistoryEntry;

let edits: HistoryEntry[] = [];
let calls: { at: string; body?: unknown }[] = [];
let refuse = new Set<string>();
let files: unknown = {};
let cloud: unknown = {};

beforeEach(() => {
  addLive();
  calls = [];
  refuse = new Set();
  edits = [
    entry("e3", { at: "2026-12-23T04:00:00Z", title: "Words for 2 pictures" }),
    entry("e2", { kind: "cloud", title: "Alt text for c.jpg" }),
    entry("e1", { at: "2026-12-21T00:00:00Z", undoneBy: "e9", title: "Old edit" }),
    entry("e0", { at: "2026-12-20T00:00:00Z", undoable: false, title: "Tags renamed" }),
    entry("s1", { at: "2026-12-19T00:00:00Z", kind: "sync", title: "Sync drake" }),
  ];
  files = {
    id: "u1",
    changes: [
      { file: "/f/a.jpg", field: "alt", from: "Pack ice", to: "Ice" },
      { file: "/f/b.jpg", field: "caption", from: "x", to: "" },
    ],
    held: [{ file: "/f/c.jpg", field: "alt" }],
  };
  cloud = {
    id: "c1",
    pictures: [{ entry: "2", name: "c.jpg", changes: [{ field: "alt", from: "Sea", to: "" }] }],
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = url.replace("/_manage/api", "").split("?")[0] as string;
    const at = `${init?.method ?? "GET"} ${path}`;
    calls.push({ at, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
    if (refuse.has(at)) return Response.json({ error: `${at} refused` }, { status: 400 });
    if (path === "/site/history")
      return Response.json([{ at: "2026-12-22T00:00:00Z", kind: "save", what: "title" }]);
    if (path === "/history") return Response.json(edits);
    if (path.startsWith("/log/")) {
      const undone = edits.find((e) => path === `/log/${e.id}/undo`);
      return Response.json(undone?.kind === "cloud" ? cloud : files);
    }
    return Response.json({});
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PAGE = { address: `/${ALBUM}/`, folder: ALBUM, file: `${ALBUM}/page.yaml` } as PageView;

/** Draws the page's History. */
const draw = (page: PageView | null = PAGE) => {
  const Shown = screenOf("history")?.Screen as NonNullable<ReturnType<typeof screenOf>>["Screen"];
  return render(
    createElement(Shown, {
      address: `/${ALBUM}/`,
      page: page ?? undefined,
      go: vi.fn<ToolProps["go"]>(),
      changed: 0,
    }),
  );
};

/** The History line that says these words. */
const line = (words: string) => screen.getByText(words).closest("li") as HTMLElement;

describe("a page's History", { tags: ["smoke"] }, () => {
  test("lists its pictures' edits among its own lines, newest first, syncs left to its own", async () => {
    draw();
    expect(await screen.findByText("Words for 2 pictures")).toBeTruthy();
    const lines = [...document.querySelectorAll(".live-what")].map((e) => e.textContent);
    expect(lines).toEqual([
      "Words for 2 pictures",
      "Alt text for c.jpg",
      "title",
      "Old edit",
      "Tags renamed",
    ]);
    expect(within(line("Words for 2 pictures")).getByText("Edited pictures")).toBeTruthy();
    expect(within(line("Old edit")).getByText("Undone")).toBeTruthy();
    expect(within(line("Tags renamed")).getByText("Can't be undone here")).toBeTruthy();
    expect(calls.map((c) => c.at)).toContain("GET /history");
  });

  test("a line whose time is no time shows it as written", async () => {
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) =>
      url.includes("/site/history")
        ? Response.json([{ at: "some day", kind: "save", what: "title" }])
        : real(url, init),
    );
    draw(null);
    expect(await screen.findByText("some day")).toBeTruthy();
  });

  test("a page with no document, or a history that can't be read, lists only its own", async () => {
    draw(null);
    expect(await screen.findByText("title")).toBeTruthy();
    expect(calls.some((c) => c.at === "GET /history")).toBe(false);
    cleanup();
    refuse.add("GET /history");
    draw();
    expect(await screen.findByText("title")).toBeTruthy();
    await waitFor(() => expect(calls.some((c) => c.at === "GET /history")).toBe(true));
    expect(screen.queryByText("Words for 2 pictures")).toBeNull();
  });
});

describe("Undo", { tags: ["sanity"] }, () => {
  test("of a write to files looks first, leaves a field changed since, then writes", async () => {
    draw();
    await screen.findByText("Words for 2 pictures");
    const undo = screen.getByRole("button", { name: "Undo Words for 2 pictures" });
    fireEvent.click(undo);
    fireEvent.click(undo);
    const look = await screen.findByText("Puts back 2 fields:");
    expect(calls.filter((c) => c.at === "POST /log/e3/undo")).toHaveLength(1);
    expect(screen.getByText("Alt text of a.jpg: Pack ice → Ice")).toBeTruthy();
    expect(screen.getByText("Caption of b.jpg: x → nothing")).toBeTruthy();
    expect(screen.getByText("1 field has changed since, so it stays as it is.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(look.parentElement));
    // Keep it: the look closes and the focus is back on Undo.
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Undo Words for 2 pictures" }),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Undo Words for 2 pictures" }));
    const write = await screen.findByRole("button", { name: "Undo 2 fields" });
    edits = edits.map((e) => (e.id === "e3" ? Object.assign({}, e, { undoneBy: "e10" }) : e));
    fireEvent.click(write);
    fireEvent.click(write);
    expect(await screen.findByText("Undone: Words for 2 pictures.")).toBeTruthy();
    expect(calls.filter((c) => c.at === "POST /previews/u1/run")).toHaveLength(1);
    // Read again: the line says it was undone.
    await waitFor(() =>
      expect(within(line("Words for 2 pictures")).getByText("Undone")).toBeTruthy(),
    );
  });

  test("a look closes on Escape, tells like lines apart, and goes with its album", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    files = {
      id: "u2",
      changes: [
        { file: "/f/one/a.jpg", field: "alt", from: "Ice", to: "" },
        { file: "/f/two/a.jpg", field: "alt", from: "Ice", to: "" },
      ],
    };
    const view = draw();
    await screen.findByText("Words for 2 pictures");
    fireEvent.click(screen.getByRole("button", { name: "Undo Words for 2 pictures" }));
    const look = (await screen.findByText("Puts back 2 fields:")).parentElement as HTMLElement;
    expect(screen.getAllByText("Alt text of a.jpg: Ice → nothing")).toHaveLength(2);
    expect(said.mock.calls.flat().join(" ")).not.toContain("same key");
    // Escape closes the look alone: the panel behind it doesn't hear the key.
    const heard = vi.fn<(e: Event) => void>();
    document.addEventListener("keydown", heard);
    fireEvent.keyDown(look, { key: "a" });
    expect(heard).toHaveBeenCalledOnce();
    heard.mockClear();
    expect(screen.getByText("Puts back 2 fields:")).toBeTruthy();
    fireEvent.keyDown(look, { key: "Escape" });
    document.removeEventListener("keydown", heard);
    expect(heard).not.toHaveBeenCalled();
    expect(screen.queryByText("Puts back 2 fields:")).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Undo Words for 2 pictures" }),
      ),
    );
    // The page has no album now: the last one's edits aren't listed under it.
    const Shown = screenOf("history")?.Screen as NonNullable<ReturnType<typeof screenOf>>["Screen"];
    view.rerender(
      createElement(Shown, {
        address: "/about/",
        page: undefined,
        go: vi.fn<ToolProps["go"]>(),
        changed: 0,
      }),
    );
    expect(screen.queryByText("Words for 2 pictures")).toBeNull();
    // What the page has left to list is read before the test ends.
    await waitFor(() => expect(calls.filter((c) => c.at === "GET /site/history")).toHaveLength(2));
    await act(async () => {
      await Promise.resolve();
    });
    said.mockRestore();
  });

  test("of an edit on the site, through the site; nothing left to put back; refusals", async () => {
    draw();
    await screen.findByText("Alt text for c.jpg");
    fireEvent.click(screen.getByRole("button", { name: "Undo Alt text for c.jpg" }));
    expect(await screen.findByText("Alt text of c.jpg: Sea → nothing")).toBeTruthy();
    expect(screen.queryByText(/changed since/)).toBeNull();
    refuse.add("POST /previews/c1/run");
    fireEvent.click(screen.getByRole("button", { name: "Undo 1 field" }));
    expect((await screen.findByRole("alert")).textContent).toBe("POST /previews/c1/run refused");
    expect(screen.getByText("This can't be undone now.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    refuse.delete("POST /previews/c1/run");
    fireEvent.click(screen.getByRole("button", { name: "Undo Alt text for c.jpg" }));
    fireEvent.click(await screen.findByRole("button", { name: "Undo 1 field" }));
    expect(await screen.findByText("Undone: Alt text for c.jpg.")).toBeTruthy();
    expect(calls.map((c) => c.at)).toContain("POST /previews/c1/run");
    // A look that finds nothing to put back offers no write.
    files = { id: "u2", changes: [] };
    fireEvent.click(screen.getByRole("button", { name: "Undo Words for 2 pictures" }));
    expect(
      await screen.findByText(
        "Nothing to put back: each field has changed since, or holds the value already.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Undo \d/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    refuse.add("POST /log/e3/undo");
    fireEvent.click(screen.getByRole("button", { name: "Undo Words for 2 pictures" }));
    expect((await screen.findByRole("alert")).textContent).toBe("POST /log/e3/undo refused");
    await act(async () => undefined);
  });
});

describe("a fact in words", { tags: ["smoke"] }, () => {
  test("by its name, or its own name when it has none", () => {
    expect(factWords("alt")).toBe("Alt text");
    expect(factWords("lens")).toBe("lens");
  });
});
