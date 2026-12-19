// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The whole window against the stand-in server, for a test of one part of it: open it on an
 * album, find tiles, press keys, and the routes an edit takes. Each part's tests use these, so
 * each part keeps its own test file.
 *
 * @module
 */

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach } from "vitest";
import { Shell } from "../../src/page/shell/Shell.tsx";
import type { Store } from "../../src/page/store/store.ts";
import {
  ANT,
  albumRoutes,
  type Call,
  fakeBrowser,
  type Routes,
  showWith,
  testStore,
  tidyPage,
} from "./page.ts";

/** The stand-in server's routes and the calls the page made, fresh for each test. */
export const win: { routes: Routes; calls: Call[] } = { routes: {}, calls: [] };

/** Sets the stand-ins up before each test of the file, and takes them down after. */
export const useWindow = (): void => {
  beforeEach(() => {
    win.routes = albumRoutes();
    win.calls = fakeBrowser(win.routes);
  });
  afterEach(tidyPage);
};

/** A tile by its name. */
export const tile = (name: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>(".tile")].find(
    (t) => t.querySelector(".name")?.textContent === name,
  );
  if (!found) throw new Error(`no tile ${name}`);
  return found;
};

/**
 * The window, open on the trip album unless told (null for none).
 *
 * @param shown Whether to wait for the trip's first tile: not when the gallery has no width yet.
 */
export const open = async (album: string | null = ANT, shown = true): Promise<Store> => {
  const store = testStore(album ?? undefined);
  showWith(store, createElement(Shell));
  if (album === ANT && shown) await waitFor(() => tile("a.jpg"));
  return store;
};

/** Nothing to do, till a promise gives its resolve. */
export const nothing = (): void => undefined;

/** Opens the Tools menu. */
export const menu = (): HTMLElement => {
  fireEvent.click(screen.getByRole("button", { name: "Tools" }));
  return screen.getByRole("menu", { name: "Tools" });
};

/** The names of the pressed tiles. */
export const pressed = (): string[] =>
  [...document.querySelectorAll<HTMLElement>(".tile[aria-pressed=true]")].map(
    (t) => t.querySelector(".name")?.textContent ?? "",
  );

/** What the count beside the filters says. */
export const count = (): string | null | undefined => document.querySelector(".count")?.textContent;

/** How many times the page called a path. */
export const read = (path: string): number => win.calls.filter((c) => c.path === path).length;

/** Presses a key on the window. */
export const press = (key: string, more: Partial<KeyboardEventInit> = {}): void => {
  fireEvent.keyDown(globalThis.window, { key, ...more });
};

/** Picks a view by its number, with Alt (⌥) as on a Mac, where ⌥ and a digit types a sign. */
export const view = (n: number): void => press("¡", { altKey: true, code: `Digit${n}` });

/** An undo's preview: the old alt back. */
export const undoPreview = (id: string, title: string) => ({
  id,
  title,
  choose: false,
  changes: [{ file: "/pics/trip/a.jpg", field: "alt", from: "A seal", to: "A penguin", key: "k" }],
  guesses: [],
  gaps: [],
  conflicts: [],
  rounds: 0,
  skipped: [],
  held: [],
  pictures: false,
});

/** The routes an edit takes: its preview, its write, its undo, and the tags. */
export const withEdits = (): void => {
  win.routes["POST /edits"] = ({ body }) => [
    200,
    {
      ...undoPreview("1", (body as { title: string }).title),
      changes: [
        { file: "/pics/trip/a.jpg", field: "alt", from: "A penguin", to: "A seal", key: "k" },
      ],
    },
  ];
  win.routes["POST /previews/1/write"] = () => [
    200,
    { written: 1, failed: [], lightroom: ["/pics/trip"], log: "L1" },
  ];
  win.routes["POST /log/L1/undo"] = () => [200, undoPreview("U1", "Undo: Words for a.jpg")];
  win.routes["POST /previews/U1/write"] = () => [200, { written: 1, failed: [], lightroom: [] }];
  win.routes["GET /tags"] = () => [
    200,
    { who: [], what: [{ tag: "penguin", pictures: 1 }], scene: [], keywords: [], people: [] },
  ];
};

/** Edits the picked picture's alt text and writes it. */
export const writeAlt = async (): Promise<void> => {
  fireEvent.click(screen.getByRole("button", { name: "Edit words" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Alt" }), { target: { value: "A seal" } });
  fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
  fireEvent.click(await screen.findByRole("button", { name: "Write 1 change" }));
};
