// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The Time tool: each mode shows its before and after as you type, and Add to Unsaved edits collects
// one change a picture; zones from places are looked up; a camera lines up with the phone.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Picture } from "../../../../src/page/api.ts";
import { ShellContext } from "../../../../src/page/shell/context.ts";
import type { Store } from "../../../../src/page/store/store.ts";
import { SHOWN_ROWS, TimeDrawer, TimeTool } from "../../../../src/page/time/index.tsx";
import { PLACED, placesRoutes, shot } from "../../../helpers/places.ts";
import {
  ANT,
  albumRoutes,
  type Call,
  fakeBrowser,
  type Routes,
  showWith,
  testStore,
  tidyPage,
} from "../../../helpers/page.ts";

let routes: Routes;
let calls: Call[];
let told: { text: string; tone?: string }[];

const [a, b, phone, none, cloud] = PLACED.pictures as Picture[];

const showPart = (store: Store, part: React.ReactElement) =>
  showWith(
    store,
    createElement(
      ShellContext.Provider,
      {
        value: {
          review: () => undefined,
          cloud: () => undefined,
          tell: (t) => told.push(t),
          jobs: [],
          writes: 0,
        },
      },
      part,
    ),
  );

/** The before and after rows, as text. */
const rows = (): string[][] =>
  [...document.querySelectorAll(".time-moves tbody tr")].map((r) =>
    [...r.children].map((c) => c.textContent ?? ""),
  );

/** Picks a mode. */
const mode = (name: string): void => {
  fireEvent.click(screen.getByRole("radio", { name }));
};

beforeEach(() => {
  routes = albumRoutes();
  placesRoutes(routes);
  calls = fakeBrowser(routes);
  told = [];
});

afterEach(tidyPage);

/** A suggested time for a picture, as Suggest places and times makes one. */
const guess = (p: Picture, taken: string) => ({
  id: `fill:${p.id}`,
  title: "Time",
  set: { taken, zone: "-03:00" },
  add: [],
  remove: [],
  targets: [{ ref: { files: p.stack?.files.map((f) => f.file) ?? [] }, was: {} }],
  source: "suggestion" as const,
  reason: "Timeline",
});

describe("the Time tool", { tags: ["smoke"] }, () => {
  test("shifts, with before and after as you type, into Unsaved edits", () => {
    const store = testStore(ANT);
    showPart(
      store,
      createElement(TimeTool, { pictures: [a as Picture, b as Picture, none as Picture] }),
    );
    const add = screen.getByRole("button", { name: "Add to Unsaved edits" });
    expect(add).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByRole("textbox", { name: "Shift by" }), {
      target: { value: "+1h" },
    });
    expect(rows()).toEqual([
      ["a.jpg", "24 Dec 2024 10:00:00 UTC−03:00", "24 Dec 2024 11:00:00 UTC−03:00"],
      ["b.jpg", "24 Dec 2024 10:30:00 UTC−03:00", "24 Dec 2024 11:30:00 UTC−03:00"],
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Add 2 to Unsaved edits" }));
    expect(store.get().changes.map((c) => c.title)).toEqual(["Time +1h: a.jpg", "Time +1h: b.jpg"]);
    expect(told).toEqual([{ text: "2 times in Unsaved edits." }]);
    // Shifted back by as much, the files' times stand: the changes go.
    fireEvent.change(screen.getByRole("textbox", { name: "Shift by" }), {
      target: { value: "-1h" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add 2 to Unsaved edits" }));
    expect(store.get().changes).toEqual([]);
  });

  test("sets an exact time, the rest moving with the earliest", () => {
    const store = testStore(ANT);
    showPart(store, createElement(TimeTool, { pictures: [b as Picture] }));
    mode("Set time");
    const box = screen.getByRole("textbox", { name: "Time" });
    expect((box as HTMLInputElement).value).toBe("2024-12-24 10:30:00");
    fireEvent.change(box, { target: { value: "2024-12-24 09:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Add 1 to Unsaved edits" }));
    expect(store.get().changes[0]?.set).toEqual({ taken: "2024-12-24 09:00:00" });
    expect(store.get().changes[0]?.album).toBe(ANT);
    expect(told).toEqual([{ text: "1 time in Unsaved edits." }]);
    tidyPage();
    fakeBrowser(routes);
    showPart(store, createElement(TimeTool, { pictures: [a as Picture, b as Picture] }));
    mode("Set time");
    expect(screen.getByText(/the rest move with it/)).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Time" }), { target: { value: "never" } });
    expect(rows()).toEqual([]);
  });

  test("sets a zone keeping the moment or the clock", () => {
    showPart(testStore(ANT), createElement(TimeTool, { pictures: [a as Picture] }));
    mode("Zone");
    const box = screen.getByRole("textbox", { name: "Zone" });
    fireEvent.change(box, { target: { value: "Nowhere/Land" } });
    expect(rows()).toEqual([]);
    fireEvent.change(box, { target: { value: "America/New_York" } });
    expect(screen.getByText("Uses America/New_York (UTC\u221205:00)")).toBeTruthy();
    fireEvent.change(box, { target: { value: "-05:00" } });
    expect(screen.getByText("Uses UTC\u221205:00")).toBeTruthy();
    expect(rows()[0]?.[2]).toBe("24 Dec 2024 08:00:00 UTC−05:00");
    fireEvent.click(screen.getByRole("radio", { name: "Keep the clock reading" }));
    expect(rows()[0]?.[2]).toBe("24 Dec 2024 10:00:00 UTC−05:00");
    fireEvent.click(screen.getByRole("radio", { name: /Keep the moment/ }));
    expect(rows()[0]?.[2]).toBe("24 Dec 2024 08:00:00 UTC−05:00");
  });

  test("a client gallery photo only the cloud has keeps no zone", () => {
    const party = {
      ...(cloud as Picture),
      taken: "2026-06-01 10:00:00",
      cloud: {
        ...(cloud as Picture).cloud,
        ref: { album: "studio/clients/lee", entry: "a" },
      },
    } as Picture;
    showPart(testStore(ANT), createElement(TimeTool, { pictures: [party] }));
    expect((screen.getByRole("radio", { name: "Zone" }) as HTMLInputElement).disabled).toBe(true);
    expect(
      (screen.getByRole("radio", { name: "Zone from place" }) as HTMLInputElement).disabled,
    ).toBe(true);
    expect(
      screen.getByText("A client gallery keeps no zone, only the clock reading."),
    ).toBeTruthy();
    tidyPage();
    // Picked with others, a zone change leaves it as it is.
    showPart(testStore(ANT), createElement(TimeTool, { pictures: [a as Picture, party] }));
    screen.getByText(/1 selected is a client gallery photo, which keep no zone/);
    mode("Zone");
    fireEvent.change(screen.getByRole("textbox", { name: "Zone" }), {
      target: { value: "-05:00" },
    });
    expect(rows()).toHaveLength(1);
  });

  test("takes the zone from each picture's place", async () => {
    const store = testStore(ANT);
    showPart(
      store,
      createElement(TimeTool, { pictures: [a as Picture, b as Picture, phone as Picture] }),
    );
    mode("Zone from place");
    fireEvent.click(screen.getByRole("button", { name: "Look up zones for 2 with a place" }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(
      ((calls.find((c) => c.path === "/places/zones") as Call).body as { points: unknown[] })
        .points,
    ).toEqual([
      // With the zone each has now, so the place's zone is read at its moment.
      { lat: -54.8, lon: -68.3, taken: "2024-12-24 10:00:00", zone: "-03:00" },
      { lat: -54.81, lon: -68.31, taken: "2024-12-24 08:31:00", zone: "-03:00" },
    ]);
    expect(rows()[0]?.[0]).toBe("a.jpg");
    routes["POST /places/zones"] = () => [500, { error: "no zones" }];
    fireEvent.click(screen.getByRole("button", { name: "Look up zones for 2 with a place" }));
    await waitFor(() => expect(told.at(-1)).toEqual({ text: "no zones", tone: "problem" }));
  });

  test("lines a camera up with the phone from one pair, for every picture by that camera", async () => {
    const store = testStore(ANT);
    showPart(store, createElement(TimeTool, { pictures: [a as Picture, phone as Picture] }));
    await waitFor(() => expect(calls.some((c) => c.path === "/albums/media")).toBe(true));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    mode("Line up");
    const pair = screen.getByRole("group", { name: "Which is the phone?" });
    // The phone is the second picked until told otherwise.
    expect(within(pair).getByText(/moves -1h29m/)).toBeTruthy();
    expect(rows().map((r) => r[0])).toEqual(["a.jpg", "b.jpg"]);
    fireEvent.click(within(pair).getByRole("radio", { name: /a\.jpg/ }));
    expect(within(pair).getByText(/Apple iPhone 16 Pro in this album moves \+1h29m/)).toBeTruthy();
    expect(rows().map((r) => r[0])).toEqual(["p.jpg"]);
    fireEvent.click(screen.getByRole("button", { name: "Add 1 to Unsaved edits" }));
    expect(store.get().changes[0]?.title).toBe("Lined up with the phone, +1h29m: p.jpg");
  });

  test("lining up needs two pictures by two cameras", () => {
    showPart(testStore(ANT), createElement(TimeTool, { pictures: [a as Picture, b as Picture] }));
    mode("Line up");
    expect(screen.getByText(/Pick two pictures of the same moment/)).toBeTruthy();
  });

  test("lining up two pictures of one moment moves nothing", () => {
    const twin = shot("t.jpg", "2024-12-24 10:00:00", {
      camera: "Apple iPhone 16 Pro",
      zone: "-03:00",
    });
    showPart(testStore(ANT), createElement(TimeTool, { pictures: [a as Picture, twin] }));
    mode("Line up");
    expect(screen.getByText(/moves nothing/)).toBeTruthy();
  });

  test("with no time picked, says Suggest places and times can find one", () => {
    showPart(testStore(ANT), createElement(TimeTool, { pictures: [none as Picture] }));
    expect(screen.getByText(/No capture times here/)).toBeTruthy();
  });

  test("works from the times before a suggestion, and says so", () => {
    const store = testStore(ANT);
    act(() => {
      store.addChange(guess(a as Picture, "2024-12-24 07:00:00"));
      store.addChange(guess(none as Picture, "2024-12-24 08:00:00"));
    });
    // Only suggested so far: nothing to work from until it is accepted.
    showPart(store, createElement(TimeTool, { pictures: [none as Picture] }));
    expect(screen.getByText(/These times are suggestions/)).toBeTruthy();
    tidyPage();
    showPart(store, createElement(TimeTool, { pictures: [a as Picture, b as Picture] }));
    expect(screen.getByText(/1 selected has a time suggested, not accepted/)).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Shift by" }), {
      target: { value: "+1h" },
    });
    // From the file's 10:00, not the suggested 07:00.
    expect(rows()[0]).toEqual([
      "a.jpg",
      "24 Dec 2024 10:00:00 UTC−03:00",
      "24 Dec 2024 11:00:00 UTC−03:00",
    ]);
    tidyPage();
    act(() => store.addChange(guess(b as Picture, "2024-12-24 07:30:00")));
    showPart(store, createElement(TimeTool, { pictures: [a as Picture, b as Picture] }));
    expect(screen.getByText(/2 selected have times suggested/)).toBeTruthy();
  });

  test("counts the rows it doesn't show", () => {
    const many = Array.from({ length: SHOWN_ROWS + 2 }, (_, i) =>
      shot(`${i}.jpg`, `2024-12-24 10:0${i % 10}:00`),
    );
    showPart(testStore(ANT), createElement(TimeTool, { pictures: [...many, cloud as Picture] }));
    fireEvent.change(screen.getByRole("textbox", { name: "Shift by" }), {
      target: { value: "-30m" },
    });
    expect(rows()).toHaveLength(SHOWN_ROWS);
    expect(screen.getByText("and 3 more")).toBeTruthy();
  });

  test("in a drawer, for the pictures picked", async () => {
    const store = testStore(ANT);
    const onClose = vi.fn<() => void>();
    showPart(store, createElement(TimeDrawer, { onClose }));
    expect(screen.getByRole("dialog", { name: "Time" })).toBeTruthy();
    await waitFor(() => expect(calls.some((c) => c.path === "/albums/media")).toBe(true));
    act(() => store.select([(a as Picture).id, (b as Picture).id]));
    expect(await screen.findByRole("dialog", { name: "Time for 2 pictures" })).toBeTruthy();
  });
});
