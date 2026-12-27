// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// The place picker over a stand-in tool: results as you type (here at once, online after a
// pause), arrows and Enter, a pasted point, a name of your own, the album's places, the map's
// pin, Replace GPS, and what it holds and remembers.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import type { Held } from "../../../../../src/site/panel/pictures/model.ts";
import type { Guesses } from "../../../../../src/site/panel/places/guesses.ts";
import { spotsOf } from "../../../../../src/site/panel/places/actions.tsx";
import { PlacePicker } from "../../../../../src/site/panel/places/picker.tsx";
import { forgetMaps, seen } from "../../../../helpers/maps.ts";

const ONLINE_PAUSE_MS = 450;

vi.mock("maplibre-gl", async () => (await import("../../../../helpers/maps.ts")).fakeMapLibre());

/** A picture with files here; with a point, one its file holds. */
const pic = (name: string, facts: Record<string, unknown> = {}): Picture =>
  ({
    id: `/p/${name}`,
    where: "local",
    facts,
    stack: { files: [{ file: `/p/${name}` }], facts },
  }) as unknown as Picture;

/** A picture the site alone has. */
const site = (name: string, facts: Record<string, unknown> = {}): Picture =>
  ({
    id: `a#${name}`,
    where: "cloud",
    facts,
    cloud: { name, ref: { album: "a", entry: "9" } },
  }) as unknown as Picture;

const USHUAIA = {
  kind: "town",
  name: "Ushuaia",
  lat: -54.8,
  lon: -68.3,
  state: "Tierra del Fuego",
  country: "Argentina",
  countryCode: "AR",
};
const NEKO = {
  kind: "named",
  name: "Neko Harbor",
  lat: -64.84,
  lon: -62.53,
  country: "Antarctica",
  countryCode: "AQ",
  feature: "HBR",
};

let calls: { at: string; body?: unknown }[];
/** What the tool finds: here, and online. */
let here: unknown[];
let online: unknown[];
let offline: string | undefined;
let near: unknown;
/** The places set by hand before, as the tool remembers them. */
let yours: unknown[];

beforeEach(() => {
  forgetMaps();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  calls = [];
  here = [USHUAIA];
  online = [USHUAIA, NEKO];
  offline = undefined;
  yours = [{ name: "Port Lockroy", lat: -64.82, lon: -63.49 }];
  near = { location: "Neko Harbor", country: "Antarctica", countryCode: "AQ", source: "online" };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const [path = "", query = ""] = url.replace("/_manage/api", "").split("?");
    const at = `${init?.method ?? "GET"} ${path}`;
    const body = init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined;
    calls.push({ at: `${at}${query ? `?${query}` : ""}`, ...(body ? { body } : {}) });
    if (at === "GET /places/search")
      return Response.json(
        new URLSearchParams(query).get("online")
          ? { places: online, ...(offline ? { offline } : {}) }
          : { places: here },
      );
    if (at === "GET /places/near") return Response.json({ name: near, town: null, region: null });
    if (at === "GET /places/yours") return Response.json({ places: yours });
    if (at === "GET /places/online") return Response.json({ resumes: Date.UTC(2026, 11, 24, 20) });
    if (at === "GET /places/countries")
      return Response.json({ type: "FeatureCollection", features: [] });
    if (at === "POST /places/remember") return Response.json({ ok: true });
    return Response.json({ error: `no ${at}` }, { status: 404 });
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Draws the picker over some pictures; what it held and whether it closed. */
const draw = async (
  pictures: readonly Picture[],
  more: { guesses?: ReadonlyMap<string, Guesses>; around?: readonly Picture[] } = {},
) => {
  const onHold = vi.fn<(edits: readonly Held[], words: string) => void>();
  const onDone = vi.fn<() => void>();
  // Drawn, with the places used before read.
  await act(async () => {
    render(
      createElement(PlacePicker, {
        spots: spotsOf(pictures),
        onHold,
        onDone,
        ...(more.guesses ? { guesses: more.guesses } : {}),
        ...(more.around ? { around: spotsOf(more.around) } : {}),
      }),
    );
  });
  return { onHold, onDone, box: screen.getByRole("combobox") };
};

/** Waits for the country at the pin to be asked for and answered. */
const landed = async (): Promise<void> => {
  await waitFor(() => expect(calls.at(-1)?.at).toMatch(/^GET \/places\/near/));
  await act(async () => {});
};

/** Types into the box, and waits out the pause before the place service is asked. */
const type = async (box: HTMLElement, value: string): Promise<void> => {
  fireEvent.change(box, { target: { value } });
  await act(async () => {
    await new Promise((r) => setTimeout(r, ONLINE_PAUSE_MS + 20));
  });
};

describe("a place picked", { tags: ["smoke"] }, () => {
  test("a town and a region found become a place's facts", async () => {
    here = [USHUAIA, { kind: "region", name: "Chile", lat: -30, lon: -71 }];
    online = here;
    const { onHold, box } = await draw([pic("a.jpg")]);
    await type(box, "ch");
    fireEvent.click(screen.getByRole("button", { name: /^Ushuaia/ }));
    fireEvent.click(screen.getByRole("button", { name: "Set place" }));
    fireEvent.click(screen.getByRole("button", { name: /^Chile/ }));
    fireEvent.click(screen.getByRole("button", { name: "Set place" }));
    expect(onHold.mock.calls.map(([edits]) => edits[0]?.edit.set)).toEqual([
      {
        lat: "-54.8",
        lon: "-68.3",
        town: "Ushuaia",
        state: "Tierra del Fuego",
        country: "Argentina",
        countryCode: "AR",
      },
      { lat: "-30", lon: "-71", country: "Chile" },
    ]);
  });

  test("the album's places are offered, most used first, once each, with all they name", async () => {
    yours = [];
    const at = { lat: -64.84, lon: -62.53 };
    const { onHold } = await draw([pic("x.jpg")], {
      around: [
        pic("b", { town: "Ushuaia", country: "Argentina", state: "TdF", countryCode: "AR" }),
        pic("a", { ...at, location: "Neko Harbor", country: "Antarctica" }),
        pic("c", { location: "Neko Harbor", country: "Antarctica" }),
        pic("d"),
      ],
    });
    const offered = screen.getAllByRole("button", { name: /, / });
    expect(offered.map((b) => b.textContent)).toEqual(["Neko Harbor, Antarctica", "Ushuaia, AR"]);
    for (const b of offered) {
      fireEvent.click(b);
      fireEvent.click(screen.getByRole("button", { name: "Set place" }));
    }
    expect(onHold.mock.calls.map(([edits]) => edits[0]?.edit.set)).toEqual([
      { lat: "-64.84", lon: "-62.53", location: "Neko Harbor", country: "Antarctica" },
      { town: "Ushuaia", state: "TdF", country: "Argentina", countryCode: "AR" },
    ]);
  });
});

describe("the place picker", { tags: ["smoke"] }, () => {
  test("shows here at once, asks online after a pause, and Enter picks", async () => {
    const { onHold, onDone, box } = await draw([pic("a.jpg"), site("e.jpg")]);
    fireEvent.change(box, { target: { value: "Ne" } });
    await screen.findByText("Ushuaia");
    // Two letters: only what is here.
    expect(calls.some((c) => c.at.includes("online=1"))).toBe(false);
    await type(box, "Neko");
    await screen.findByText("Neko Harbor");
    expect(calls.filter((c) => c.at.includes("online=1"))).toHaveLength(1);
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(screen.getByRole("button", { name: /Neko Harbor/ }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(
      screen.getByRole("button", {
        name: "Pictures on the site only keep the town, not the exact spot.",
      }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Set place" }));
    const [edits, words] = onHold.mock.calls[0] ?? [];
    expect(words).toBe("Place Neko Harbor, Antarctica: 2 pictures");
    expect(edits?.map((h) => h.edit)).toEqual([
      {
        files: ["/p/a.jpg"],
        set: {
          lat: "-64.84",
          lon: "-62.53",
          location: "Neko Harbor",
          country: "Antarctica",
          countryCode: "AQ",
        },
        clear: ["town", "state"],
      },
      {
        files: [],
        cloud: [{ album: "a", entry: "9" }],
        set: { location: "Neko Harbor", country: "Antarctica", countryCode: "AQ" },
        clear: ["town", "state"],
      },
    ]);
    // A named place it set is found first next time.
    await waitFor(() =>
      expect(calls.find((c) => c.at === "POST /places/remember")?.body).toEqual({
        name: "Neko Harbor",
        lat: -64.84,
        lon: -62.53,
        country: "Antarctica",
        countryCode: "AQ",
      }),
    );
    expect(onDone).toHaveBeenCalled();
  });

  test("a plain town used before comes back as a town, and is remembered as one again", async () => {
    // As the tool hands back a town set by hand: its name is its town.
    yours = [
      {
        name: "Ushuaia",
        lat: -54.8,
        lon: -68.3,
        town: "Ushuaia",
        state: "Tierra del Fuego",
        country: "Argentina",
        countryCode: "AR",
      },
    ];
    near = { country: "Argentina", countryCode: "AR", source: "offline" };
    here = [];
    const { onHold } = await draw([pic("a.jpg")]);
    fireEvent.click(await screen.findByRole("button", { name: /^Ushuaia/ }));
    const go = screen.getByRole("button", { name: "Set place" });
    await waitFor(() => expect(go).toHaveProperty("disabled", false));
    fireEvent.click(go);
    const whole = {
      town: "Ushuaia",
      state: "Tierra del Fuego",
      country: "Argentina",
      countryCode: "AR",
    };
    // A town, with no location of the same name beside it.
    expect(onHold.mock.calls[0]?.[0][0]?.edit.set).toEqual({
      lat: "-54.8",
      lon: "-68.3",
      ...whole,
    });
    await waitFor(() =>
      expect(calls.find((c) => c.at === "POST /places/remember")?.body).toEqual({
        name: "Ushuaia",
        lat: -54.8,
        lon: -68.3,
        ...whole,
      }),
    );
  });

  test("a place used before comes back whole, and is remembered whole again", async () => {
    // As the tool hands back what was remembered: its town, state and country code with it.
    yours = [
      {
        name: "Brown Station",
        lat: -64.9,
        lon: -62.87,
        town: "Paradise Harbor",
        state: "Graham Land",
        country: "Antarctica",
        countryCode: "AQ",
      },
    ];
    near = { country: "Antarctica", countryCode: "AQ", source: "offline" };
    const { onHold } = await draw([pic("a.jpg")]);
    fireEvent.click(await screen.findByRole("button", { name: /^Brown Station/ }));
    const go = screen.getByRole("button", { name: "Set place" });
    await waitFor(() => expect(go).toHaveProperty("disabled", false));
    fireEvent.click(go);
    const whole = {
      town: "Paradise Harbor",
      state: "Graham Land",
      country: "Antarctica",
      countryCode: "AQ",
    };
    expect(onHold.mock.calls[0]?.[0][0]?.edit.set).toEqual({
      lat: "-64.9",
      lon: "-62.87",
      location: "Brown Station",
      ...whole,
    });
    await waitFor(() =>
      expect(calls.find((c) => c.at === "POST /places/remember")?.body).toEqual({
        name: "Brown Station",
        lat: -64.9,
        lon: -62.87,
        ...whole,
      }),
    );
  });

  test("arrows go round, and a name of its own is offered at the pin", async () => {
    here = [];
    online = [];
    const { onHold, box } = await draw([pic("a.jpg", { lat: -64.8, lon: -63.5 })]);
    await type(box, "Our camp");
    const own = await screen.findByRole("button", { name: /Use “Our camp”/ });
    fireEvent.keyDown(box, { key: "ArrowUp" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(own.getAttribute("aria-pressed")).toBe("true");
    // The name sits at the picture's own GPS point: there is nothing to replace it with yet.
    expect(screen.queryByRole("checkbox", { name: "Replace this picture's GPS" })).toBeNull();
    // A name of its own takes the country its pin is in, so the picture still has a place.
    await landed();
    fireEvent.click(screen.getByRole("button", { name: "Set place" }));
    expect(onHold.mock.calls[0]?.[0][0]?.edit).toEqual({
      files: ["/p/a.jpg"],
      set: { location: "Our camp", country: "Antarctica", countryCode: "AQ" },
      clear: ["town", "state"],
    });
  });

  test("a name of its own with no country to be found leaves each picture's country as it is", async () => {
    here = [];
    online = [];
    near = null;
    // The panel draws in a shadow root: the control that opened the picker is the one focused there.
    const host = document.body.appendChild(document.createElement("div"));
    const shadow = host.attachShadow({ mode: "open" });
    const opener = shadow.appendChild(document.createElement("button"));
    opener.focus();
    const { onHold, onDone, box } = await draw([
      pic("a.jpg", { lat: -64.8, lon: -63.5, town: "Port Lockroy", country: "Antarctica" }),
    ]);
    await type(box, "Port Lock");
    fireEvent.click(await screen.findByRole("button", { name: /Use “Port Lock”/ }));
    await landed();
    fireEvent.click(screen.getByRole("button", { name: "Set place" }));
    expect(onHold.mock.calls[0]?.[0][0]?.edit).toEqual({
      files: ["/p/a.jpg"],
      set: { location: "Port Lock" },
      clear: ["town", "state"],
    });
    // Closed, the control that opened it has the focus again.
    expect(onDone).toHaveBeenCalled();
    cleanup();
    await act(async () => {});
    expect(shadow.activeElement).toBe(opener);
    host.remove();
  });

  test("Replace moves a picture's own GPS point; the rest are named", async () => {
    const gps = { lat: -54.79, lon: -68.29 };
    const { onHold, box } = await draw([
      pic("a.jpg", gps),
      pic("b.jpg", gps),
      pic("c.jpg", gps),
      pic("d.jpg"),
    ]);
    await type(box, "Ushu");
    fireEvent.click(await screen.findByRole("button", { name: /Ushuaia/ }));
    expect(screen.getByText("Keeps its own GPS: a.jpg, b.jpg, +1")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "Replace GPS on the 3 pictures that have it",
      }),
    );
    expect(screen.queryByText(/Keeps its own GPS/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Set place" }));
    expect(onHold.mock.calls[0]?.[0]).toHaveLength(1);
    expect(onHold.mock.calls[0]?.[0][0]?.edit.set).toMatchObject({ lat: "-54.8" });
  });

  test("a pasted point is named, and stays where it was pasted", async () => {
    const { onHold, box } = await draw([pic("a.jpg")]);
    fireEvent.change(box, { target: { value: "-64.84, -62.53" } });
    fireEvent.click(await screen.findByRole("button", { name: /Neko Harbor/ }));
    expect(calls.some((c) => c.at === "GET /places/near?lat=-64.84&lon=-62.53")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Set place" }));
    expect(onHold.mock.calls[0]?.[0][0]?.edit.set).toMatchObject({
      lat: "-64.84",
      lon: "-62.53",
      location: "Neko Harbor",
    });
  });

  test("refuses a point no place on Earth has, and 0, 0, without asking", async () => {
    const { box } = await draw([pic("a.jpg")]);
    for (const value of ["91, 200", "0, 0"]) {
      const asked = calls.length;
      fireEvent.change(box, { target: { value } });
      expect(screen.getByRole("alert").textContent).toBe("Not a place on Earth.");
      expect(calls.length).toBe(asked);
      expect(screen.getByRole("button", { name: "Set place" })).toHaveProperty("disabled", true);
    }
  });

  test("offers the album's places and those used before; a click on the map is a point", async () => {
    const { onHold } = await draw([pic("a.jpg")], {
      around: [pic("b.jpg", { town: "Ushuaia", country: "Argentina", countryCode: "AR" })],
    });
    expect(screen.getByText("In this album")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ushuaia, AR" }));
    await screen.findByRole("button", { name: "Port Lockroy" });
    fireEvent.click(screen.getByRole("button", { name: "Port Lockroy" }));
    // The map's pin moves the point of the place picked.
    const map = seen.maps.at(-1);
    act(() => map?.fire("load"));
    act(() => map?.fire("click", { lngLat: { lat: -64.8256, lng: -63.4942 } }));
    await landed();
    fireEvent.click(screen.getByRole("button", { name: "Set place" }));
    expect(onHold.mock.calls[0]?.[0][0]?.edit.set).toEqual({
      lat: "-64.8256",
      lon: "-63.4942",
      location: "Port Lockroy",
      country: "Antarctica",
      countryCode: "AQ",
    });
  });

  test("says when lookups are out, and when they resume", async () => {
    offline = "limit";
    const { box } = await draw([pic("a.jpg")]);
    await type(box, "Neko");
    expect((await screen.findByText(/Online lookups resume at/)).textContent).toMatch(/\d/);
    offline = "unreachable";
    await type(box, "Nekos");
    expect(await screen.findByText("Offline: showing places on this machine")).toBeTruthy();
    offline = "off";
    await type(box, "Nekoss");
    await screen.findByText("Online lookups are off");
    // It is about a search by words: a point typed, or nothing, asks the service for nothing.
    fireEvent.change(box, { target: { value: "-64.84, -62.53" } });
    expect(screen.queryByText("Online lookups are off")).toBeNull();
    fireEvent.change(box, { target: { value: "" } });
    expect(screen.queryByText("Online lookups are off")).toBeNull();
    await landed();
  });

  test("a place with no country waits for its pin's: shown once known, and not set without", async () => {
    let answer: (() => void) | undefined;
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.includes("/places/near"))
        await new Promise<void>((r) => {
          answer = r;
        });
      return real(url, init);
    });
    const { onHold, box } = await draw([pic("a.jpg")]);
    fireEvent.click(screen.getByRole("button", { name: /^Port Lockroy/ }));
    const setIt = screen.getByRole("button", { name: "Set place" });
    // The lookup is out: set now, the place would go without its country.
    await waitFor(() => expect(answer).toBeDefined());
    expect(setIt).toHaveProperty("disabled", true);
    fireEvent.submit(box.closest("form") as HTMLFormElement);
    expect(onHold).not.toHaveBeenCalled();
    await act(async () => answer?.());
    await waitFor(() => expect(setIt).toHaveProperty("disabled", false));
    // The line that says what will be set says the country too.
    expect(screen.getByText("Port Lockroy, Antarctica")).toBeTruthy();
    fireEvent.click(setIt);
    expect(onHold.mock.calls[0]?.[0][0]?.edit.set).toMatchObject({
      location: "Port Lockroy",
      country: "Antarctica",
    });
  });

  test("Enter while composing text is the keyboard's: nothing is picked", async () => {
    const { box } = await draw([pic("a.jpg")]);
    await type(box, "Ushuaia");
    await screen.findAllByRole("option");
    fireEvent.keyDown(box, { key: "Enter", isComposing: true });
    fireEvent.keyDown(box, { key: "Enter", keyCode: 229 });
    expect(screen.queryByRole("button", { name: "Set place" })).toHaveProperty("disabled", true);
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Set place" })).toHaveProperty("disabled", false),
    );
  });

  test("Enter picks the result the arrows are on, and Enter again sets it", async () => {
    const { onHold, onDone, box } = await draw([pic("a.jpg")]);
    await type(box, "Ushuaia");
    await screen.findAllByRole("option");
    expect(box.getAttribute("aria-autocomplete")).toBe("list");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onHold).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onHold).toHaveBeenCalledTimes(1);
    expect(onHold.mock.calls[0]?.[0][0]?.edit.set).toMatchObject({ town: "Ushuaia" });
    expect(onDone).toHaveBeenCalled();
  });

  test("a note that lookups are out, come after the words changed, is let go", async () => {
    offline = "limit";
    let answer: (() => void) | undefined;
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.includes("/places/online"))
        await new Promise<void>((r) => {
          answer = r;
        });
      return real(url, init);
    });
    const { box } = await draw([pic("a.jpg")]);
    await type(box, "Neko");
    await waitFor(() => expect(answer).toBeDefined());
    // The words change, and the service answers them: then the old note comes.
    offline = undefined;
    const old = answer;
    answer = undefined;
    await type(box, "Nekos");
    await act(async () => old?.());
    expect(screen.queryByText(/Online lookups resume at/)).toBeNull();
  });

  test("when the tool can't answer: the typed name, the point unnamed, and nothing set before a pick", async () => {
    offline = "limit";
    const { onHold, box } = await draw([pic("a.jpg")]);
    // Keys with nothing to pick, and a form sent with nothing picked, do nothing.
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.submit(box.closest("form") as HTMLFormElement);
    expect(onHold).not.toHaveBeenCalled();
    vi.stubGlobal("fetch", async () => Response.json({ error: "stopped" }, { status: 500 }));
    await type(box, "Neko");
    const own = await screen.findByRole("button", { name: /Use “Neko”/ });
    // A press keeps the focus in the box.
    expect(fireEvent.mouseDown(own)).toBe(false);
    fireEvent.change(box, { target: { value: "-64.84, -62.53" } });
    await waitFor(() => expect(screen.queryByRole("button", { name: /Use “Neko”/ })).toBeNull());
    // A click on the map with nothing picked is a point of its own.
    fireEvent.change(box, { target: { value: "" } });
    const map = seen.maps.at(-1);
    act(() => map?.fire("load"));
    act(() => map?.fire("click", { lngLat: { lat: -64.8, lng: -63.5 } }));
    // The country its pin is in is asked for: until that ends, it can't be set without one.
    const setIt = screen.getByRole("button", { name: "Set place" });
    await waitFor(() => expect(setIt).toHaveProperty("disabled", false));
    fireEvent.click(setIt);
    expect(onHold.mock.calls[0]?.[0][0]?.edit.set).toEqual({ lat: "-64.8", lon: "-63.5" });
  });

  test("Replace GPS is offered once the place chosen has a point of its own", async () => {
    const { box } = await draw([pic("a.jpg", { lat: -64.8, lon: -63.5 })]);
    await type(box, "Our camp");
    fireEvent.click(await screen.findByRole("button", { name: /Use “Our camp”/ }));
    expect(screen.queryByRole("checkbox", { name: "Replace this picture's GPS" })).toBeNull();
    // The pin moved on the map: now the picture's GPS could go there.
    const map = seen.maps.at(-1);
    act(() => map?.fire("load"));
    act(() => map?.fire("click", { lngLat: { lat: -64.9, lng: -63.6 } }));
    expect(screen.getByRole("checkbox", { name: "Replace this picture's GPS" })).toBeTruthy();
    await landed();
  });

  test("the results are a list a screen reader follows: the arrows move its active option", async () => {
    const { box } = await draw([pic("a.jpg")]);
    await type(box, "Ushu");
    const list = await screen.findByRole("listbox", { name: "Places found" });
    const options = within(list).getAllByRole("option");
    expect(box.getAttribute("aria-expanded")).toBe("true");
    expect(box.getAttribute("aria-controls")).toBe(list.id);
    expect(box.getAttribute("aria-activedescendant")).toBe(options[0]?.id);
    expect(options[0]?.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(box.getAttribute("aria-activedescendant")).toBe(options[1]?.id);
    expect(options[1]?.getAttribute("aria-selected")).toBe("true");
    expect(options[0]?.getAttribute("aria-selected")).toBe("false");
  });

  test("an online search that fails leaves what was found on this Mac", async () => {
    const { box } = await draw([pic("a.jpg")]);
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) =>
      url.includes("online=1")
        ? Response.json({ error: "stopped" }, { status: 500 })
        : real(url, init),
    );
    await type(box, "Ushuaia");
    // After the online search has failed: the town found here is still offered, and it stops looking.
    await waitFor(() => expect(screen.queryByText("Looking…")).toBeNull());
    expect(screen.getByRole("button", { name: /^Ushuaia/ })).toBeTruthy();
  });

  test("the same place found twice is two rows, each its own", async () => {
    here = [USHUAIA, USHUAIA];
    online = [USHUAIA, USHUAIA];
    const { box } = await draw([pic("a.jpg")]);
    await type(box, "Ushuaia");
    // Drawn with no two keys the same: the console guard would stop a clash.
    expect(await screen.findAllByRole("option")).toHaveLength(2);
  });

  test("an answer for words since changed is let go", async () => {
    const { box } = await draw([pic("a.jpg")]);
    here = [USHUAIA];
    fireEvent.change(box, { target: { value: "Ush" } });
    here = [NEKO];
    fireEvent.change(box, { target: { value: "Nek" } });
    await screen.findByText("Neko Harbor");
    expect(screen.queryByText("Ushuaia")).toBeNull();
  });

  test("lookups out: when they resume can't be read, it says only that they are out", async () => {
    offline = "limit";
    const { box } = await draw([pic("a.jpg")]);
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) =>
      url.includes("/places/online")
        ? Response.json({ error: "stopped" }, { status: 500 })
        : real(url, init),
    );
    await type(box, "Neko");
    expect(await screen.findByText("Offline: showing places on this machine")).toBeTruthy();
  });

  test("shows what one picture has now, with where it came from; Cancel closes", async () => {
    const { onHold, onDone } = await draw([
      pic("a.jpg", { lat: -64.84, lon: -62.53, location: "Neko Harbor", country: "Antarctica" }),
    ]);
    expect(screen.getByText("Now:")).toBeTruthy();
    expect(screen.getByText("Neko Harbor, Antarctica")).toBeTruthy();
    expect(screen.getByText("From GPS in the file")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onHold).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalled();
  });

  test("Clear place takes the names off and leaves each picture's own GPS", async () => {
    const { onHold } = await draw([
      pic("a.jpg", { lat: -64.84, lon: -62.53, location: "Neko Harbor", country: "Antarctica" }),
      site("e.jpg", { town: "Ushuaia" }),
      pic("n.jpg"),
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Clear place" }));
    const [edits, words] = onHold.mock.calls[0] ?? [];
    expect(words).toBe("Place taken off 2 pictures");
    const names = ["location", "town", "state", "country", "countryCode"];
    expect(edits?.map((h) => h.edit)).toEqual([
      { files: ["/p/a.jpg"], set: {}, clear: names },
      { files: [], cloud: [{ album: "a", entry: "9" }], set: {}, clear: names },
    ]);
  });

  test("a place set in an edit waiting is said as yours, and its own copy is no pin around it", async () => {
    const own = { lat: -54.8, lon: -68.3 };
    const set = {
      ...pic("a.jpg", { lat: -64.8, lon: -63.5, location: "Neko Harbor" }),
      stack: { files: [{ file: "/p/a.jpg" }], facts: own },
    } as unknown as Picture;
    // The album's list holds the same picture as another object, and one other.
    const around = [{ ...set }, pic("b.jpg", { lat: -54.9, lon: -68.4 })];
    await draw([set], { around });
    expect(screen.getByText("Set by you")).toBeTruthy();
    expect(screen.queryByText("From GPS in the file")).toBeNull();
    const map = seen.maps.at(-1);
    act(() => map?.fire("load"));
    const pins = JSON.stringify(map?.sources["pins"]?.data);
    expect(pins).toContain("/p/b.jpg");
    expect(pins).not.toContain("/p/a.jpg");
  });

  test("accepts the pictures' best guesses at once", async () => {
    const accept: Held[] = [{ title: "Place for a.jpg", edit: { files: ["/p/a.jpg"], set: {} } }];
    const { onHold } = await draw([pic("a.jpg"), pic("b.jpg")], {
      guesses: new Map([
        ["/p/a.jpg", { place: { how: "guess", text: "Ushuaia", reasons: [], accept } }],
      ]),
    });
    expect(screen.getByText("Now: none of 2 have a place")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Accept 1 guess" }));
    expect(onHold).toHaveBeenCalledWith(accept, "1 guess accepted");
  });
});
