// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Places and times over a stand-in tool and a stand-in MapLibre: the map and the table, picking,
// the location history's path, and each change (a place, a fill, a shift, a zone) held for Save
// edits rather than written.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import type { Held } from "../../../../../src/site/panel/pictures/model.ts";
import { Places } from "../../../../../src/site/panel/places/Places.tsx";
import { FIT_PADDING } from "../../../../../src/site/panel/places/PlaceMap.tsx";
import { WideContext } from "../../../../../src/site/panel/registry.ts";
import { type FakeMap, forgetMaps, seen } from "../../../../helpers/maps.ts";

vi.mock("maplibre-gl", async () => (await import("../../../../helpers/maps.ts")).fakeMapLibre());

/** A picture with files here. */
const pic = (name: string, facts: Record<string, unknown> = {}): Picture =>
  ({
    id: `/p/${name}`,
    where: "local",
    facts,
    stack: { files: [{ file: `/p/${name}` }] },
  }) as unknown as Picture;

const PICTURES: Picture[] = [
  pic("a.jpg", {
    taken: "2024-12-24 10:00:00",
    zone: "-03:00",
    lat: -54.8,
    lon: -68.3,
    town: "Ushuaia",
  }),
  pic("b.jpg", { taken: "2024-12-24 11:00:00", zone: "-03:00" }),
  pic("n.jpg"),
  { id: "a#9", where: "cloud", facts: {}, cloud: { name: "c.jpg" } } as unknown as Picture,
];

/** What the stand-in tool answers, and what it was asked. */
interface Tool {
  timeline: boolean;
  points: [number, number, number][];
  unread?: string[];
  town: Record<string, unknown> | null;
  suggestions: { target: number; set: Record<string, string>; reasons: string[] }[];
  names: (string | null)[];
  fail: Set<string>;
  calls: { at: string; body?: unknown }[];
}
let tool: Tool;

beforeEach(() => {
  forgetMaps();
  tool = {
    timeline: true,
    points: [
      [Date.UTC(2024, 11, 24, 13), -54.8, -68.3],
      [Date.UTC(2024, 11, 24, 18), -54.7, -68.2],
    ],
    town: { lat: -54.8, lon: -68.3, town: "Ushuaia", country: "Argentina", countryCode: "AR" },
    suggestions: [{ target: 0, set: { lat: "-54.8", lon: "-68.3" }, reasons: ["Timeline"] }],
    names: ["America/Argentina/Ushuaia"],
    fail: new Set(),
    calls: [],
  };
  vi.stubGlobal(
    "ResizeObserver",
    class {
      readonly heard: () => void;
      constructor(heard: () => void) {
        this.heard = heard;
      }
      observe(): void {
        this.heard();
      }
      disconnect(): void {}
    },
  );
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const [path = "", query = ""] = url.replace("/_manage/api", "").split("?");
    const at = `${init?.method ?? "GET"} ${path}`;
    const body = init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined;
    tool.calls.push({ at: query ? `${at}?${query}` : at, ...(body ? { body } : {}) });
    if (tool.fail.has(at)) return Response.json({ error: `${at} refused` }, { status: 400 });
    switch (at) {
      case "GET /places/path":
        return Response.json({
          timeline: tool.timeline,
          points: query ? tool.points : [],
          ...(tool.unread ? { unread: tool.unread } : {}),
        });
      case "GET /places/countries":
        return Response.json({ type: "FeatureCollection", features: [] });
      case "GET /places/town":
      case "GET /places/near":
        return Response.json({ town: tool.town });
      case "POST /places/fill":
        return Response.json({ suggestions: tool.suggestions, gaps: [1] });
      case "POST /places/zones":
        return Response.json({ zones: [], names: tool.names });
      default:
        return Response.json({ error: `no ${at}` }, { status: 404 });
    }
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetMaps();
});

/** Draws the screen; what it held and whether it went back. */
const draw = (held: Held[] = [], pictures: Picture[] = PICTURES) => {
  const onHold = vi.fn<(edits: readonly Held[], said: string) => void>();
  const onBack = vi.fn<() => void>();
  const ask = vi.fn<() => () => void>(() => () => undefined);
  render(
    createElement(
      WideContext,
      { value: ask },
      createElement(Places, { pictures, held, onHold, onBack }),
    ),
  );
  return { onHold, onBack, ask };
};

/** The stand-in map, once it has loaded. */
const loaded = (): FakeMap => {
  const m = seen.maps[0] as FakeMap;
  act(() => m.fire("load"));
  return m;
};

/** The ids of the pins in a source. */
const idsIn = (m: FakeMap, source: string): unknown[] =>
  (m.sources[source] as { data: { features: { properties: { id: string } }[] } }).data.features.map(
    (f) => f.properties.id,
  );

/** Picks some pictures in the table. */
const pick = (...names: string[]): void => {
  for (const name of names) fireEvent.click(screen.getByRole("checkbox", { name: `Pick ${name}` }));
};

describe("the map and the table", { tags: ["smoke"] }, () => {
  test("asks for Wide, draws the pins and the rows, and a pin picks its picture", async () => {
    const { ask, onBack } = draw([
      { title: "moved", edit: { files: ["/p/b.jpg"], set: { lat: "-54.9", lon: "-68.1" } } },
    ]);
    expect(ask).toHaveBeenCalled();
    expect(await screen.findByRole("heading", { name: "Places and times" })).toBeTruthy();
    const m = loaded();
    expect(m.sources["streets"]).toBeTruthy();
    expect(m.layers.find((l) => l.id === "roads")?.before).toBe("track-line");
    expect(m.resize).toHaveBeenCalled();
    expect(idsIn(m, "pins")).toEqual(["/p/a.jpg", "/p/b.jpg"]);
    const images = (
      m.sources["pins"] as { data: { features: { properties: { image: string } }[] } }
    ).data.features;
    expect(images.map((f) => f.properties.image)).toEqual(["pin-known", "pin-moved"]);
    expect(m.fitBounds.mock.calls[0]?.[1]).toMatchObject({ padding: FIT_PADDING });
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows.map((r) => r.textContent)).toEqual([
      "PictureTimePlace",
      "a.jpg2024-12-24 10:00:00 -03:00Ushuaia",
      "b.jpg2024-12-24 11:00:00 -03:00-54.9000, -68.1000",
      "n.jpgNo timeNo place",
      "c.jpgNo timeNo place",
    ]);
    expect(screen.getByRole("status").textContent).toBe(
      "Pick pictures to change their place or time.",
    );
    act(() => m.fire("click points", { features: [{ properties: { id: "/p/a.jpg" } }] }));
    act(() => m.fire("click points", { features: [] }));
    expect(idsIn(m, "chosen")).toEqual(["/p/a.jpg"]);
    expect(screen.getByRole("status").textContent).toBe("1 of 4 picked");
    act(() => m.fire("click chosen", { features: [{ properties: { id: "/p/a.jpg" } }] }));
    expect(idsIn(m, "chosen")).toEqual([]);
    // The map fits the pins once, not on each pick.
    expect(m.fitBounds).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("checkbox", { name: "Pick every picture" }));
    expect(screen.getByRole("status").textContent).toBe("4 of 4 picked");
    expect(screen.getByText(/1 picture is only in the cloud/)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Pick every picture" }));
    expect(screen.getByRole("status").textContent).toBe(
      "Pick pictures to change their place or time.",
    );
    fireEvent.keyDown(screen.getByRole("heading", { name: "Places and times" }), { key: "Escape" });
    expect(onBack).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Back to pictures" }));
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  test("with no WebGL says so; the table still works", async () => {
    seen.noWebGl = true;
    draw();
    expect(await screen.findByText(/The map can't be drawn here/)).toBeTruthy();
    expect(screen.getByRole("table")).toBeTruthy();
  });

  test("leaves the map when it goes, and outlines that come late are let go", async () => {
    let answer: ((r: Response) => void) | undefined;
    const late = new Promise<Response>((resolve) => {
      answer = resolve;
    });
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      url.includes("countries") ? late : real(url, init),
    );
    draw();
    const m = seen.maps[0] as FakeMap;
    cleanup();
    expect(m.removed).toBe(true);
    answer?.(Response.json({ type: "FeatureCollection", features: [{}] }));
    await new Promise((r) => setTimeout(r, 0));
    expect((m.sources["countries"] as { data: { features: unknown[] } }).data.features).toEqual([]);
  });

  test("draws the outlines, and draws on without them", async () => {
    draw();
    const m = loaded();
    await waitFor(() => expect(m.sources["countries"]?.setData).toHaveBeenCalled());
    cleanup();
    forgetMaps();
    // Outlines read before the map has loaded its style are drawn once it has.
    draw();
    const early = seen.maps[0] as FakeMap;
    await waitFor(() =>
      expect(tool.calls.some((c) => c.at === "GET /places/countries")).toBe(true),
    );
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(early.sources["countries"]?.setData).not.toHaveBeenCalled();
    act(() => early.fire("load"));
    await waitFor(() => expect(early.sources["countries"]?.setData).toHaveBeenCalled());
    cleanup();
    forgetMaps();
    tool.fail.add("GET /places/countries");
    draw();
    expect(seen.maps).toHaveLength(1);
    // The refusal comes back before the test ends.
    await waitFor(() =>
      expect(tool.calls.filter((c) => c.at === "GET /places/countries")).toHaveLength(3),
    );
    await act(() => new Promise((r) => setTimeout(r, 0)));
  });
});

describe("the location history", { tags: ["smoke"] }, () => {
  test("draws its path over the pictures' days, once asked", async () => {
    draw();
    const m = loaded();
    const show = await screen.findByRole("checkbox", { name: "Show my location history" });
    fireEvent.click(show);
    await waitFor(() =>
      expect((m.sources["track"] as { data: { features: unknown[] } }).data.features).toHaveLength(
        2,
      ),
    );
    expect(tool.calls.some((c) => /\/places\/path\?from=\d+&to=\d+/.test(c.at))).toBe(true);
  });

  test("says when it has nothing in these days, or can't be read, or there is none", async () => {
    tool.points = [];
    draw();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Show my location history" }));
    expect(await screen.findByText(/nothing in these pictures' days/)).toBeTruthy();
    cleanup();
    tool.unread = ["bad.json can't be read"];
    draw();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Show my location history" }));
    expect(await screen.findByText(/Some location history can't be read: bad.json/)).toBeTruthy();
    cleanup();
    tool.timeline = false;
    draw();
    expect(await screen.findByText(/No location history yet/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Fill places/ })).toBeNull();
    cleanup();
    tool.fail.add("GET /places/path");
    draw();
    expect((await screen.findByRole("alert")).textContent).toBe("GET /places/path refused");
  });
});

describe("a place", { tags: ["smoke"] }, () => {
  test("found by name, held for the pictures picked", async () => {
    const { onHold } = draw();
    await screen.findByRole("checkbox", { name: "Show my location history" });
    const box = screen.getByRole("textbox", { name: "Place" });
    const find = screen.getByRole("button", { name: "Find" }) as HTMLButtonElement;
    expect(find.disabled).toBe(true);
    fireEvent.change(box, { target: { value: "Ushuaia" } });
    find.focus();
    fireEvent.click(find);
    // Busy, Find keeps the focus and asks nothing more.
    expect(find.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(find);
    fireEvent.click(find);
    expect(await screen.findByText("Ushuaia, Argentina")).toBeTruthy();
    expect(tool.calls.filter((c) => c.at.startsWith("GET /places/town"))).toHaveLength(1);
    expect(document.activeElement).toBe(find);
    const put = screen.getByRole("button", { name: "Put these 0 here" }) as HTMLButtonElement;
    expect(put.disabled).toBe(true);
    pick("b.jpg", "n.jpg");
    fireEvent.click(screen.getByRole("button", { name: "Put these 2 here" }));
    expect(onHold).toHaveBeenCalledWith(
      [
        {
          title: "Place Ushuaia, Argentina: 2 pictures",
          edit: {
            files: ["/p/b.jpg", "/p/n.jpg"],
            set: {
              lat: "-54.8",
              lon: "-68.3",
              town: "Ushuaia",
              country: "Argentina",
              countryCode: "AR",
            },
            clear: ["state"],
          },
        },
      ],
      "1 edit waits for Save edits on the Pictures row.",
    );
  });

  test("a place by name only has no pin, and the screen says so", async () => {
    draw([], [...PICTURES, pic("t.jpg", { town: "Ushuaia", country: "Argentina" })]);
    expect(
      await screen.findByText(
        "1 picture has a place by name only, with no point, so no pin: find its town below and put it there to pin it.",
      ),
    ).toBeTruthy();
    cleanup();
    draw([], [pic("t.jpg", { country: "Argentina" }), pic("u.jpg", { town: "Ushuaia" })]);
    expect(await screen.findByText(/^2 pictures have a place by name only/)).toBeTruthy();
    cleanup();
    draw();
    await screen.findByRole("checkbox", { name: "Show my location history" });
    expect(screen.queryByText(/by name only/)).toBeNull();
  });

  test("a point keeps the point typed, with the nearest town's names; a name not found says so", async () => {
    draw();
    await screen.findByRole("checkbox", { name: "Show my location history" });
    fireEvent.change(screen.getByRole("textbox", { name: "Place" }), {
      target: { value: "-54.5, -68.5" },
    });
    fireEvent.submit(screen.getByRole("form", { name: "Place" }));
    expect(await screen.findByText("Ushuaia, Argentina")).toBeTruthy();
    expect(tool.calls.some((c) => c.at === "GET /places/near?lat=-54.5&lon=-68.5")).toBe(true);
    tool.town = null;
    fireEvent.submit(screen.getByRole("form", { name: "Place" }));
    expect(await screen.findByText("-54.5, -68.5")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Place" }), {
      target: { value: "Atlantis" },
    });
    fireEvent.submit(screen.getByRole("form", { name: "Place" }));
    expect((await screen.findByRole("alert")).textContent).toBe("No town called Atlantis.");
    expect(screen.queryByRole("button", { name: /^Put / })).toBeNull();
    // Nothing typed asks nothing.
    const asked = tool.calls.length;
    fireEvent.change(screen.getByRole("textbox", { name: "Place" }), { target: { value: " " } });
    fireEvent.submit(screen.getByRole("form", { name: "Place" }));
    expect(tool.calls).toHaveLength(asked);
  });

  test("filled from the location history, looked at, then held", async () => {
    const { onHold } = draw();
    pick("a.jpg", "c.jpg");
    fireEvent.click(
      await screen.findByRole("button", { name: "Fill places from my location history" }),
    );
    expect(await screen.findByText("1 place found; 1 left with none.")).toBeTruthy();
    expect(tool.calls.find((c) => c.at === "POST /places/fill")?.body).toEqual({
      kind: "places",
      targets: [["/p/a.jpg"]],
      context: ["/p/b.jpg", "/p/n.jpg"],
    });
    expect(screen.getByText("Place for a.jpg (Timeline)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(onHold.mock.calls[0]?.[0]).toHaveLength(1);
    expect(screen.queryByText("Place for a.jpg (Timeline)")).toBeNull();
    tool.suggestions = [];
    fireEvent.click(screen.getByRole("button", { name: "Fill places from my location history" }));
    expect(await screen.findByText("No places found; 1 left with none.")).toBeTruthy();
    tool.fail.add("POST /places/fill");
    fireEvent.click(screen.getByRole("button", { name: "Fill places from my location history" }));
    expect((await screen.findByRole("alert")).textContent).toBe("POST /places/fill refused");
  });
});

describe("a time", { tags: ["smoke"] }, () => {
  test("shifted, or a shift that can't be read said so", async () => {
    const { onHold } = draw();
    await screen.findByRole("checkbox", { name: "Show my location history" });
    pick("a.jpg", "b.jpg");
    const form = screen.getByRole("form", { name: "Shift the time by" });
    fireEvent.change(screen.getByRole("textbox", { name: "Shift the time by" }), {
      target: { value: "soon" },
    });
    fireEvent.submit(form);
    expect(screen.getByRole("alert").textContent).toBe("Write a shift such as +1h or -30m.");
    fireEvent.change(screen.getByRole("textbox", { name: "Shift the time by" }), {
      target: { value: "+1h" },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Shift" }));
    expect(onHold.mock.calls[0]?.[0].map((h) => h.title)).toEqual([
      "Time +1h: a.jpg",
      "Time +1h: b.jpg",
    ]);
    // A picture with no time doesn't move.
    pick("a.jpg", "b.jpg", "n.jpg");
    fireEvent.submit(form);
    expect(screen.getByText("Nothing changes: the pictures already have that.")).toBeTruthy();
  });

  test("a zone, keeping the clock reading or the moment, or each picture's place's zone", async () => {
    const { onHold } = draw();
    await screen.findByRole("checkbox", { name: "Show my location history" });
    pick("a.jpg", "b.jpg");
    const form = screen.getByRole("form", { name: "Time zone" });
    fireEvent.change(screen.getByRole("textbox", { name: "Time zone" }), {
      target: { value: "Moon/Base" },
    });
    fireEvent.submit(form);
    expect(screen.getByRole("alert").textContent).toMatch(/^Write an offset/);
    fireEvent.change(screen.getByRole("textbox", { name: "Time zone" }), {
      target: { value: "+01:00" },
    });
    fireEvent.click(screen.getByRole("radio", { name: /Keep the clock reading/ }));
    fireEvent.click(within(form).getByRole("button", { name: "Set the zone" }));
    expect(onHold.mock.calls[0]?.[0][0]).toEqual({
      title: "Zone +01:00, keeping the clock reading: a.jpg",
      edit: { files: ["/p/a.jpg"], set: { zone: "+01:00" } },
    });
    fireEvent.click(screen.getByRole("radio", { name: /Keep the moment/ }));
    fireEvent.click(within(form).getByRole("button", { name: "Zone from each picture's place" }));
    // Its place's zone is the one it has: nothing changes.
    expect(
      await screen.findByText("Nothing changes: the pictures already have that."),
    ).toBeTruthy();
    expect(tool.calls.find((c) => c.at === "POST /places/zones")?.body).toEqual({
      points: [{ lat: -54.8, lon: -68.3, taken: "2024-12-24 10:00:00", zone: "-03:00" }],
    });
    expect(onHold).toHaveBeenCalledOnce();
    tool.names = ["Europe/Paris"];
    fireEvent.click(within(form).getByRole("button", { name: "Zone from each picture's place" }));
    await waitFor(() => expect(onHold).toHaveBeenCalledTimes(2));
    expect(onHold.mock.calls[1]?.[0][0]?.title).toBe(
      "Zone from place Europe/Paris, keeping the moment: a.jpg",
    );
    tool.names = [null];
    fireEvent.click(within(form).getByRole("button", { name: "Zone from each picture's place" }));
    await waitFor(() => expect(screen.getByText(/^Nothing changes/)).toBeTruthy());
    // Pictures with no place ask nothing.
    pick("a.jpg");
    const asked = tool.calls.length;
    fireEvent.click(within(form).getByRole("button", { name: "Zone from each picture's place" }));
    await waitFor(() => expect(screen.getByText(/^Nothing changes/)).toBeTruthy());
    expect(tool.calls).toHaveLength(asked);
  });
});
