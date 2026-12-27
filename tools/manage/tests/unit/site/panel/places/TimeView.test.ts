// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Time and place over a stand-in tool and a stand-in MapLibre, at each dock width: the camera
// columns, a clock that disagrees and its fix, the Location column's names, picking pictures,
// and the map.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import type { Dock } from "../../../../../src/site/panel/kit/dock.ts";
import type { Held } from "../../../../../src/site/panel/pictures/model.ts";
import { fakeMapLibre, type FakeMap, forgetMaps, seen } from "../../../../helpers/maps.ts";
import { pageLoad } from "../../../../helpers/page-load.ts";

const modules = async () => ({
  ...(await import("../../../../../src/site/panel/kit/dock.ts")),
  ...(await import("../../../../../src/site/panel/places/TimeView.tsx")),
});
let panel: Awaited<ReturnType<typeof modules>>;

const GUESS_WAIT = 400;

const COLUMNS_FIT = 4;

vi.mock("maplibre-gl", () => fakeMapLibre());

/** A picture of a camera. */
const pic = (name: string, camera: string, facts: Record<string, unknown>): Picture =>
  ({
    id: `/p/${name}`,
    where: "local",
    facts,
    stack: {
      files: [{ file: `/p/${name}` }],
      facts,
      camera,
      gear: [{ kind: "camera", name: camera === "R8" ? "Canon EOS R8" : "GoPro HERO12" }],
    },
  }) as unknown as Picture;

const TIMES = ["09:39", "12:26", "14:03", "16:02"];
const PICTURES: Picture[] = [
  ...TIMES.map((t, i) =>
    pic(`IMG_${i}.CR3`, "R8", {
      taken: `2024-12-24 ${t}:00`,
      zone: "-03:00",
      ...(i === 0 ? { lat: -64.8, lon: -63.5 } : {}),
    }),
  ),
  // The GoPro: no zone, its clock three hours behind.
  ...TIMES.map((t, i) => {
    const h = Number(t.slice(0, 2)) - 3;
    return pic(`GX_${i}.MP4`, "HERO", {
      taken: `2024-12-24 ${String(h).padStart(2, "0")}${t.slice(2)}:20`,
    });
  }),
  pic("late.jpg", "R8", { taken: "2024-12-25 08:00:00", zone: "-03:00" }),
  pic("none.jpg", "R8", {}),
];

let calls: string[];
/** Whether the location history answers. */
let historyFails = false;
/** Why a location history file wasn't read. */
let historyUnread: string[] = [];
/** What Fill in suggests. */
let filled: unknown[] = [];
beforeEach(async () => {
  panel = await pageLoad(modules);
  filled = [];
  historyFails = false;
  historyUnread = [];
  forgetMaps();
  calls = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const [path = ""] = url.replace("/_manage/api", "").split("?");
    calls.push(`${init?.method ?? "GET"} ${path}`);
    if (path === "/places/path" && historyFails)
      return Response.json({ error: "no" }, { status: 500 });
    if (path === "/places/path")
      return Response.json({
        timeline: true,
        points: [[Date.UTC(2024, 11, 24, 12, 40), -64.82, -63.49]],
        unread: historyUnread,
      });
    if (path === "/places/near") return Response.json({ name: { location: "Port Lockroy" } });
    if (path === "/places/countries")
      return Response.json({ type: "FeatureCollection", features: [] });
    if (path === "/places/fill") return Response.json({ suggestions: filled, gaps: [] });
    return Response.json({ error: "no" }, { status: 404 });
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetMaps();
});

/** Lets the view's own asks (the history, the names, the guesses) answer. */
const settle = () =>
  act(async () => {
    await new Promise((done) => setTimeout(done, GUESS_WAIT + 50));
  });

/** The view at Panel width, for these pictures, with nothing heard. */
const view = (pictures: readonly Picture[]) =>
  createElement(
    panel.DockContext.Provider,
    { value: "panel" as Dock },
    createElement(panel.TimeView, {
      pictures,
      onHold: () => undefined,
      selected: new Set<string>(),
      onSelect: () => undefined,
      onOpen: () => undefined,
    }),
  );

/** The second camera's column head, as it reads. */
const head = (): string =>
  within(screen.getByRole("table")).getAllByRole("columnheader")[2]?.textContent ?? "";

/** Draws the view at a width, once its asks have answered; what it held, selected and opened. */
const draw = async (
  dock: Dock,
  selected: ReadonlySet<string> = new Set(),
  pictures: readonly Picture[] = PICTURES,
) => {
  const onHold = vi.fn<(edits: readonly Held[], words: string) => void>();
  const onSelect = vi.fn<(next: ReadonlySet<string>) => void>();
  const onOpen = vi.fn<(id: string) => void>();
  render(
    createElement(
      panel.DockContext.Provider,
      { value: dock },
      createElement(panel.TimeView, { pictures, onHold, selected, onSelect, onOpen }),
    ),
  );
  await settle();
  return { onHold, onSelect, onOpen };
};

describe("Wide", { tags: ["smoke"] }, () => {
  test("a column a camera and Location, time going down, the off clock tinted with its fix", async () => {
    const { onHold } = await draw("wide");
    const table = screen.getByRole("table");
    const heads = within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(heads[1]).toContain("−03:00 · 6");
    expect(heads[1]).toContain("Others read against it");
    expect(heads[1]).toContain("−03:00 · 6");
    expect(heads[2]).toContain("GoPro HERO12");
    expect(heads[2]).toContain("no zone · 4");
    expect(heads[2]).toContain("Clock looks 3 h behind · −03:00");
    expect(heads[3]).toContain("Location");
    expect(screen.getByText("Tue, Dec 24")).toBeTruthy();
    expect(screen.getByText("Wed, Dec 25")).toBeTruthy();
    expect(screen.getByText("10 pictures · 2 cameras")).toBeTruthy();
    // The history's point is named, never shown as coordinates.
    expect(await screen.findByText("Port Lockroy")).toBeTruthy();
    expect(screen.queryByText(/°S/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    const [edits, words] = onHold.mock.calls[0] ?? [];
    expect(words).toBe("GoPro HERO12 clock shifted for 4 pictures");
    expect(edits?.[0]?.edit).toEqual({
      files: ["/p/GX_0.MP4"],
      set: { taken: "2024-12-24 09:39:20", zone: "-03:00" },
    });
  });

  test("Not now sets the fix aside, says so, and keeps it aside when the view is opened again", async () => {
    await draw("wide");
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
    expect(head()).toContain("Fix set aside");
    expect(head()).not.toContain("nothing to compare");
    cleanup();
    await draw("wide");
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
    expect(head()).toContain("Fix set aside");
  });

  test("Apply with every picture's time far off holds nothing and says so", async () => {
    // Read from 2020, every picture of 2024 is in the future: none of them is shifted.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2020, 0, 1) });
    try {
      const { onHold } = await draw("wide");
      fireEvent.click(screen.getByRole("button", { name: "Apply" }));
      const [edits, words] = onHold.mock.calls[0] ?? [];
      expect(edits).toHaveLength(0);
      expect(words).toBe(
        "GoPro HERO12: no time shifted. Its pictures' times are far off and need a look first.",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  test("a picture selects on a click and opens on Enter or a double click; a head picks its camera", async () => {
    const { onSelect, onOpen } = await draw("wide", new Set(["/p/IMG_1.CR3"]));
    const one = screen.getByRole("button", { name: "IMG_0.CR3, Dec 24 09:39 −03:00" });
    fireEvent.click(one);
    expect([...(onSelect.mock.calls[0]?.[0] ?? [])]).toEqual(["/p/IMG_1.CR3", "/p/IMG_0.CR3"]);
    fireEvent.keyDown(one, { key: "Enter" });
    fireEvent.doubleClick(one);
    expect(onOpen.mock.calls).toEqual([["/p/IMG_0.CR3"], ["/p/IMG_0.CR3"]]);
    expect(
      screen
        .getByRole("button", { name: "IMG_1.CR3, Dec 24 12:26 −03:00" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select GoPro HERO12" }));
    expect(onSelect.mock.calls[1]?.[0].size).toBe(5);
  });

  test("a selected picture unselects; a camera's box unselects all of it; other keys open nothing", async () => {
    const gopro = PICTURES.filter((p) => p.id.includes("GX_")).map((p) => p.id);
    const { onSelect, onOpen } = await draw("wide", new Set(gopro));
    const one = screen.getByRole("button", { name: /^GX_0\.MP4, / });
    fireEvent.keyDown(one, { key: "a" });
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(one);
    expect(onSelect.mock.calls[0]?.[0].has("/p/GX_0.MP4")).toBe(false);
    fireEvent.click(screen.getByRole("checkbox", { name: "Select GoPro HERO12" }));
    expect(onSelect.mock.calls[1]?.[0].size).toBe(0);
  });

  test("each day's rows are a group under its heading; a place is said again at a new day", async () => {
    historyFails = true;
    const two = [
      pic("a.jpg", "R8", { taken: "2024-12-24 10:00:00", zone: "-03:00", lat: -64.8, lon: -63.5 }),
      pic("b.jpg", "R8", { taken: "2024-12-24 11:00:00", zone: "-03:00", lat: -64.8, lon: -63.5 }),
      pic("c.jpg", "R8", { taken: "2024-12-25 10:00:00", zone: "-03:00", lat: -64.8, lon: -63.5 }),
    ];
    await draw("wide", new Set(), two);
    const groups = within(screen.getByRole("table"))
      .getAllByRole("rowgroup")
      .filter((g) => g.localName === "tbody");
    expect(groups).toHaveLength(2);
    expect(within(groups[0] as HTMLElement).getAllByRole("row")).toHaveLength(3);
    expect(within(groups[1] as HTMLElement).getAllByRole("row")).toHaveLength(2);
    // Said once down the first day, and again where the second starts.
    await waitFor(() => expect(screen.getAllByText("Port Lockroy")).toHaveLength(2));
    expect(within(groups[1] as HTMLElement).getByText("Port Lockroy")).toBeTruthy();
  });

  test("the day headings stick under the camera headers; many cameras scroll sideways", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        readonly run: () => void;
        constructor(run: () => void) {
          this.run = run;
        }
        observe(): void {
          this.run();
        }
        disconnect(): void {}
      },
    );
    await draw("wide");
    const table = screen.getByRole("table");
    expect(table.style.getPropertyValue("--tp-head-h")).toBe("0px");
    expect(table.parentElement?.hasAttribute("data-many")).toBe(false);
    cleanup();
    const many = Array.from({ length: COLUMNS_FIT }, (_, i) => {
      const p = pic(`c${i}.jpg`, `Cam ${i}`, { taken: `2024-12-24 1${i}:00:00`, zone: "-03:00" });
      // Each its own camera, by name too.
      Object.assign(p.stack as object, { gear: [{ kind: "camera", name: `Camera ${i}` }] });
      return p;
    });
    await draw("wide", new Set(), many);
    const scroll = screen.getByRole("table").parentElement as HTMLElement;
    // Its cameras and Location are one more than fit.
    expect(scroll.hasAttribute("data-many")).toBe(true);
    expect(scroll.style.getPropertyValue("--tp-columns")).toBe(String(COLUMNS_FIT + 1));
  });

  test("a location history file that can't be read is named", async () => {
    historyUnread = ["couldn't read /p/Timeline.json: is its drive connected?"];
    await draw("wide");
    expect(
      screen.getByText(
        "Location history not used: couldn't read /p/Timeline.json: is its drive connected?",
      ),
    ).toBeTruthy();
  });

  test("with no location history, Location reads from the pictures", async () => {
    historyFails = true;
    await draw("wide");
    expect(screen.getByRole("columnheader", { name: "Location" }).textContent).toContain(
      "from the pictures",
    );
  });

  test("those with no time are a chip that selects them; the map comes on Map", async () => {
    const { onSelect } = await draw("wide");
    fireEvent.click(screen.getByRole("button", { name: "1 without a time" }));
    expect([...(onSelect.mock.calls[0]?.[0] ?? [])]).toEqual(["/p/none.jpg"]);
    expect(seen.maps).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Map" }));
    expect(seen.maps).toHaveLength(1);
    await settle();
  });

  test("with no picture that has a time, a line says so beside the chip for them", async () => {
    await draw("wide", new Set(), [pic("none.jpg", "R8", {}), pic("nor.jpg", "R8", {})]);
    expect(screen.getByText("No pictures with a time match the filter.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByRole("button", { name: "2 without a time" })).toBeTruthy();
  });

  test("Apply says how many pictures it shifts: not one whose time is far off", async () => {
    await draw("wide", new Set(), [
      ...PICTURES,
      pic("old.MP4", "HERO", { taken: "1970-01-01 00:00:00" }),
    ]);
    // The GoPro has five pictures; the one from 1970 is left for a look.
    expect(screen.getByRole("button", { name: "Apply" }).getAttribute("title")).toMatch(
      /^Shift all 4 of/,
    );
    await settle();
  });

  test("a guess not yet accepted is a pin, and still a picture without a place", async () => {
    filled = [
      {
        target: 1,
        set: { lat: "-64.8", lon: "-63.4", town: "Port Lockroy" },
        reasons: ["from IMG_0.CR3, 4 min after"],
        notes: [{ reason: "from IMG_0.CR3, 4 min after", facts: ["place"] }],
      },
    ];
    await draw("full");
    await waitFor(() => expect(calls).toContain("POST /places/fill"));
    await settle();
    expect(screen.getByRole("button", { name: "9 without a place" })).toBeTruthy();
    const m = seen.maps[0] as FakeMap;
    act(() => m.fire("load"));
    expect(JSON.stringify(m.sources["pins"]?.data)).toContain("guess");
  });
});

describe("Panel", { tags: ["smoke"] }, () => {
  test("a camera a filter takes away gives its column to the first one left", async () => {
    const drawn = render(view(PICTURES));
    await settle();
    fireEvent.click(within(screen.getByRole("toolbar")).getByRole("button", { name: /GoPro/ }));
    expect(screen.getAllByRole("columnheader")[1]?.textContent).toContain("GoPro HERO12");
    // Filtered to the R8's pictures alone: its column shows, not an empty table.
    drawn.rerender(view(PICTURES.filter((p) => !p.id.includes("GX_"))));
    await settle();
    const heads = screen.getAllByRole("columnheader");
    expect(heads).toHaveLength(2);
    expect(heads[1]?.textContent).toContain("Canon EOS R8");
  });

  test("one column at a time, its own hours only, with a switch", async () => {
    await draw("panel");
    const switcher = screen.getByRole("toolbar");
    expect(
      within(switcher)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual([
      "Canon EOS R8",
      "GoPro HERO12, Clock looks off",
      "Location",
      "1 without a time",
      "Map",
    ]);
    expect(screen.getAllByRole("columnheader")).toHaveLength(2);
    // The R8 by itself: 09, 12, 14, 16 and the next day's 08; not the GoPro's early hours.
    expect(screen.queryByText("06:00")).toBeNull();
    fireEvent.click(within(switcher).getByRole("button", { name: /GoPro/ }));
    expect(screen.getByText("06:00")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Apply" })).toBeTruthy();
    fireEvent.click(within(switcher).getByRole("button", { name: "Location" }));
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "−03:00",
      expect.stringContaining("Location"),
    ]);
    fireEvent.click(within(switcher).getByRole("button", { name: "Map" }));
    expect(screen.queryByRole("table")).toBeNull();
    expect(seen.maps).toHaveLength(1);
    fireEvent.click(within(switcher).getByRole("button", { name: "Map" }));
    expect(screen.getByRole("table")).toBeTruthy();
    await settle();
  });
});

describe("Full", { tags: ["smoke"] }, () => {
  test("the map beside the columns from the start", async () => {
    await draw("full");
    expect(screen.getByRole("table")).toBeTruthy();
    expect(seen.maps).toHaveLength(1);
    await waitFor(() => expect(calls).toContain("POST /places/fill"));
  });

  test("a pin selects its picture or unselects it; those with no place are a chip", async () => {
    const { onSelect } = await draw("full", new Set(["/p/IMG_0.CR3"]));
    const m = seen.maps[0] as FakeMap;
    act(() => m.fire("load"));
    act(() => m.fire("click chosen", { features: [{ properties: { id: "/p/IMG_0.CR3" } }] }));
    expect(onSelect.mock.calls[0]?.[0].size).toBe(0);
    act(() => m.fire("click points", { features: [{ properties: { id: "/p/GX_0.MP4" } }] }));
    expect([...(onSelect.mock.calls[1]?.[0] ?? [])]).toEqual(["/p/IMG_0.CR3", "/p/GX_0.MP4"]);
    fireEvent.click(screen.getByRole("button", { name: "9 without a place" }));
    expect(onSelect.mock.calls[2]?.[0].size).toBe(10);
    await settle();
  });

  test("with no pictures, a line says so", async () => {
    render(
      createElement(panel.TimeView, {
        pictures: [],
        onHold: () => undefined,
        selected: new Set<string>(),
        onSelect: () => undefined,
        onOpen: () => undefined,
      }),
    );
    expect(screen.getByText("No pictures with a time match the filter.")).toBeTruthy();
  });
});

describe("working through it", { tags: ["smoke"] }, () => {
  test("a day's menu shifts the day or one camera of it, or sets its place", async () => {
    const { onHold } = await draw("wide");
    fireEvent.click(screen.getByRole("button", { name: "Tue, Dec 24: shift or place" }));
    expect(screen.getAllByRole("menuitem").map((b) => b.textContent)).toEqual([
      "Shift the day (8)",
      "Shift Canon EOS R8 (4)",
      "Shift GoPro HERO12 (4)",
      "Set place for the day (8)",
    ]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Shift GoPro HERO12 (4)" }));
    fireEvent.change(screen.getByLabelText("Shift by"), { target: { value: "+2h 59m" } });
    fireEvent.submit(screen.getByRole("form", { name: "Shift time" }));
    expect(onHold.mock.calls[0]?.[0].map((h) => h.edit.files[0])).toEqual([
      "/p/GX_0.MP4",
      "/p/GX_1.MP4",
      "/p/GX_2.MP4",
      "/p/GX_3.MP4",
    ]);
    expect(screen.queryByRole("form", { name: "Shift time" })).toBeNull();
    // The next day's menu has no camera of its own to offer: it has one.
    fireEvent.click(screen.getByRole("button", { name: "Wed, Dec 25: shift or place" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Set place for the day (1)" }));
    expect(screen.getByRole("combobox")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("combobox")).toBeNull();
    // Escape closes a day's form too, the focus back on the day's menu.
    const menu = screen.getByRole("button", { name: "Wed, Dec 25: shift or place" });
    fireEvent.click(menu);
    fireEvent.click(screen.getByRole("menuitem", { name: "Set place for the day (1)" }));
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(document.activeElement).toBe(menu);
    fireEvent.click(menu);
    fireEvent.click(screen.getByRole("menuitem", { name: /^Shift the day/ }));
    const shift = screen.getByRole("form", { name: "Shift time" });
    // A key that isn't Escape, or one something nearer took, leaves it open.
    fireEvent.keyDown(shift, { key: "a" });
    expect(screen.getByRole("form", { name: "Shift time" })).toBeTruthy();
    fireEvent.keyDown(shift, { key: "Escape" });
    expect(screen.queryByRole("form", { name: "Shift time" })).toBeNull();
    await settle();
  });

  test("a day's place picker offers the day's guesses to accept", async () => {
    filled = [
      {
        target: 0,
        set: { town: "Port Lockroy" },
        reasons: ["from IMG_9.CR3, 4 min before"],
        notes: [{ reason: "from IMG_9.CR3, 4 min before", facts: ["place"] }],
      },
    ];
    const { onHold } = await draw("wide");
    fireEvent.click(screen.getByRole("button", { name: "Tue, Dec 24: shift or place" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Set place for the day/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Accept 1 guess" }));
    expect(onHold.mock.calls[0]?.[1]).toBe("1 guess accepted");
    await settle();
  });

  test("Escape clears the selection, but not from a field", async () => {
    const { onSelect } = await draw("wide", new Set(["/p/IMG_0.CR3"]));
    fireEvent.keyDown(screen.getByRole("button", { name: /^IMG_1\.CR3/ }), { key: "Escape" });
    expect(onSelect.mock.calls[0]?.[0].size).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Tue, Dec 24: shift or place" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Shift the day (8)" }));
    // In the day's form Escape closes the form and no more.
    fireEvent.keyDown(screen.getByLabelText("Shift by"), { key: "Escape" });
    expect(screen.queryByRole("form", { name: "Shift time" })).toBeNull();
    fireEvent.keyDown(screen.getAllByRole("checkbox")[0] as HTMLElement, { key: "Escape" });
    fireEvent.keyDown(screen.getByRole("button", { name: /^IMG_1\.CR3/ }), { key: "a" });
    expect(onSelect).toHaveBeenCalledTimes(1);
    await settle();
  });

  test("a column whose clock is off says each picture's time; days say their year across years", async () => {
    await draw("wide", new Set(), [
      ...PICTURES,
      pic("old.jpg", "R8", { taken: "1970-01-01 00:00:00", zone: "-03:00" }),
    ]);
    expect(screen.getAllByText("06:39").length).toBeGreaterThan(0);
    expect(screen.getByText("Tue, Dec 24, 2024")).toBeTruthy();
    expect(screen.getByText("Thu, Jan 1, 1970")).toBeTruthy();
    await settle();
  });

  test("clocks far off are a chip that selects them", async () => {
    const { onSelect } = await draw("wide", new Set(), [
      ...PICTURES,
      pic("old.jpg", "R8", { taken: "1970-01-01 00:00:00" }),
      pic("ahead.jpg", "R8", { taken: "2031-06-01 12:00:00" }),
    ]);
    fireEvent.click(screen.getByRole("button", { name: "2 odd times" }));
    expect([...(onSelect.mock.calls[0]?.[0] ?? [])]).toEqual(["/p/old.jpg", "/p/ahead.jpg"]);
  });

  test("a camera's fix leaves a clock far off for a look", async () => {
    const { onHold } = await draw("wide", new Set(), [
      ...PICTURES,
      pic("GX_old.MP4", "HERO", { taken: "1970-01-01 00:00:00" }),
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onHold.mock.calls[0]?.[1]).toBe("GoPro HERO12 clock shifted for 4 pictures");
    await settle();
  });

  test("the map: a cluster's pictures to select or place, and those far from the rest", async () => {
    const far = pic("paris.jpg", "R8", {
      taken: "2024-12-26 10:00:00",
      zone: "+01:00",
      lat: 48.85,
      lon: 2.35,
    });
    const near = [1, 2, 3].map((i) =>
      pic(`ice${i}.jpg`, "R8", {
        taken: `2024-12-24 1${i}:30:00`,
        zone: "-03:00",
        lat: -64.8,
        lon: -63.5,
      }),
    );
    const { onSelect, onHold } = await draw("full", new Set(["/p/IMG_1.CR3"]), [
      ...PICTURES,
      ...near,
      far,
    ]);
    const m = seen.maps[0] as FakeMap;
    act(() => m.fire("load"));
    expect(screen.getByText("Far from the rest:")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "paris.jpg" }));
    expect(m.easeTo).toHaveBeenLastCalledWith({ center: [2.35, 48.85], zoom: 8 });
    seen.leaves = [
      { properties: { id: "/p/ice1.jpg" } },
      { properties: { id: "/p/ice2.jpg" } },
      {},
    ];
    await act(async () =>
      m.fire("click clusters", {
        features: [{ properties: { cluster_id: 7, point_count: 2 } }],
        lngLat: { lat: -64.8, lng: -63.5 },
      }),
    );
    // The map is asked for every picture the cluster holds, by its own count.
    expect(m.sources["pins"]?.getClusterLeaves).toHaveBeenLastCalledWith(7, 2, 0);
    const group = screen.getByRole("region", { name: "2 pictures here" });
    expect(within(group).getByText("ice1.jpg, ice2.jpg")).toBeTruthy();
    fireEvent.click(within(group).getByRole("button", { name: "Select these" }));
    expect([...(onSelect.mock.calls[0]?.[0] ?? [])]).toEqual([
      "/p/IMG_1.CR3",
      "/p/ice1.jpg",
      "/p/ice2.jpg",
    ]);
    fireEvent.click(within(group).getByRole("button", { name: "Set place here" }));
    // The picker opens on the cluster's spot, named by the place service.
    fireEvent.click(await within(group).findByRole("button", { name: /^Port Lockroy/ }));
    await waitFor(() =>
      expect(within(group).getByRole("button", { name: "Set place" })).toHaveProperty(
        "disabled",
        false,
      ),
    );
    fireEvent.click(within(group).getByRole("button", { name: "Set place" }));
    expect(onHold.mock.calls[0]?.[0][0]?.edit).toMatchObject({
      files: ["/p/IMG_1.CR3"],
      set: { lat: "-64.8", lon: "-63.5", location: "Port Lockroy" },
    });
    // A cluster with nothing to give, or a click with no cluster, changes nothing.
    await act(async () =>
      m.fire("click clusters", { features: [{ properties: {} }], lngLat: { lat: 0, lng: 0 } }),
    );
    // A cluster the map can no longer open changes nothing either.
    vi.mocked(m.sources["pins"]?.getClusterLeaves)?.mockRejectedValueOnce(new Error("gone"));
    await act(async () =>
      m.fire("click clusters", {
        features: [{ properties: { cluster_id: 8 } }],
        lngLat: { lat: 0, lng: 0 },
      }),
    );
    expect(m.sources["pins"]?.getClusterLeaves).toHaveBeenLastCalledWith(8, Infinity, 0);
    expect(screen.getByRole("region", { name: "2 pictures here" })).toBeTruthy();
    fireEvent.click(within(group).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("region", { name: "2 pictures here" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(m.easeTo).toHaveBeenLastCalledWith({ zoom: 4 });
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    await settle();
  });
});
