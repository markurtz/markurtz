// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A section's screen on its own: what a typed From or To may be, and the rows that name a section
// by its id when its title changes.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Edit, PageView } from "../../../../../src/site/panel/api.ts";
import type { EditorProps } from "../../../../../src/site/panel/registry.ts";
import { SectionScreen } from "../../../../../src/site/panel/structure/SectionScreen.tsx";
import { sectionsOf } from "../../../../../src/site/panel/structure/sections.ts";

const view = (body: readonly unknown[]): PageView =>
  ({
    address: "/studio/albums/antarctica/",
    folder: "studio/albums/antarctica",
    stamp: "s",
    title: "T",
    summary: "",
    rows: [],
    kind: "album",
    doc: { body },
  }) as unknown as PageView;

beforeEach(() => {
  vi.stubGlobal("fetch", async () => Response.json({ pictures: [], offline: [] }));
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

/** Lets the reads on their way land. */
const settle = (): Promise<void> => act(() => new Promise<void>((done) => setTimeout(done, 5)));

/** Draws the first section's screen; what it writes is heard. */
const draw = async (body: readonly unknown[]) => {
  const save = vi.fn<(edits: readonly Edit[]) => void>();
  const row = { id: "body.0", kind: "section", text: "" };
  render(
    createElement(SectionScreen, {
      page: view(body),
      row,
      save,
      failed: [],
      go: () => undefined,
      typing: undefined,
      onTyping: () => undefined,
    } as unknown as EditorProps),
  );
  await settle();
  return save;
};

/** Types a span for a section: what the screen says of it, else what it writes. */
const spanned = async (from: string, to: string): Promise<unknown> => {
  cleanup();
  sessionStorage.clear();
  const save = await draw([{ section: "A" }]);
  fireEvent.click(screen.getByRole("button", { name: "Add a rule" }));
  fireEvent.change(await screen.findByLabelText("From"), { target: { value: from } });
  const last = screen.getByLabelText("To");
  fireEvent.change(last, { target: { value: to } });
  fireEvent.submit(last.closest("form") as HTMLFormElement);
  await settle();
  const said = screen.queryByRole("alert")?.textContent;
  expect(save).toHaveBeenCalledTimes(said === undefined ? 1 : 0);
  return (
    said ?? Object.fromEntries((save.mock.lastCall?.[0] ?? []).map((e) => [e.path[2], e.value]))
  );
};

describe("a section's span of time", { tags: ["sanity"] }, () => {
  test.each([
    ["2024-12-24", "2024-12-25"],
    ["2024-12", ""],
    ["", "2024"],
    ["2024-12-24T18:00", "2024-12-24T19:30"],
    // The same day, and a time inside the day it ends on, are in order: a day's end is its last
    // second.
    ["2024-12-24", "2024-12-24"],
    ["2024-12-24T18:00", "2024-12-24"],
    ["2024-12", "2024-12-01"],
  ])("takes a real day, month, year or time: from %j to %j", async (from, to) => {
    expect(await spanned(from, to)).toEqual({ ...(from && { from }), ...(to && { to }) });
  });

  test.each([
    ["Christmas", ""],
    ["2024-02-31", ""],
    ["2024-12-24", "24/12/2024"],
  ])("refuses what is none: from %j to %j", async (from, to) => {
    expect(await spanned(from, to)).toMatch(/^Give a day or a time/);
  });

  test.each([
    ["2024-12-25", "2024-12-24"],
    ["2024-12-24T18:00", "2024-12-24T09:00"],
    ["2025", "2024-12"],
  ])("refuses an end before its start: from %j to %j", async (from, to) => {
    expect(await spanned(from, to)).toBe("To is before From.");
  });
});

/** Gives the first section a title, and answers what is written. */
const retitled = async (body: readonly unknown[], title: string) => {
  const save = await draw(body);
  const box = screen.getByRole("textbox", { name: "Title" });
  fireEvent.change(box, { target: { value: title } });
  fireEvent.blur(box);
  return save.mock.lastCall?.[0];
};

/** The id a section takes from its title. */
const idOf = (title: string): string | undefined => sectionsOf(view([{ section: title }]))[0]?.id;

describe("a section's new title", { tags: ["sanity"] }, () => {
  test("takes the rows placed by its id along, in the same write", async () => {
    const was = idOf("The Drake");
    const next = idOf("Open sea");
    expect(was).toBeDefined();
    expect(next).not.toBe(was);
    const page = [
      { section: "The Drake" },
      { text: "Swells.", place: { section: was } },
      { section: "Lockroy" },
      { note: "Huts.", place: { section: idOf("Lockroy") } },
      { look: "route-map", place: { section: was } },
    ];
    expect(await retitled(page, "Open sea")).toEqual([
      { path: ["body", 0, "section"], value: "Open sea" },
      { path: ["body", 1, "place", "section"], value: next },
      { path: ["body", 4, "place", "section"], value: next },
    ]);
  });

  test("leaves them when its id stays", async () => {
    const page = [
      { section: "The Drake" },
      { text: "Swells.", place: { section: idOf("The Drake") } },
    ];
    expect(idOf("The Drake!")).toBe(idOf("The Drake"));
    expect(await retitled(page, "The Drake!")).toEqual([
      { path: ["body", 0, "section"], value: "The Drake!" },
    ]);
  });
});
