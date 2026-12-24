// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// Shift time and Set place over a stand-in tool: what each previews, what it holds (for files
// here and for pictures the site alone has), and what it says when nothing changes.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import type { Held } from "../../../../../src/site/panel/pictures/model.ts";
import {
  SetPlace,
  ShiftTime,
  shortTime,
  spotsOf,
} from "../../../../../src/site/panel/places/actions.tsx";
import { movedText } from "../../../../../src/site/panel/places/time-text.ts";
import type { Guesses } from "../../../../../src/site/panel/places/guesses.ts";

/** A picture with files here. */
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

const T = { taken: "2024-12-24 10:00:00", zone: "-03:00" };
const PICTURES = [
  pic("a.jpg", { ...T, lat: -54.8, lon: -68.3 }),
  pic("b.jpg", { taken: "2024-12-24 11:30:00" }),
  pic("c.jpg", T),
  pic("d.jpg", T),
  site("e.jpg", T),
  pic("n.jpg"),
];

let calls: { at: string; body?: unknown }[];
let town: Record<string, unknown> | null;
/** The zones' names the tool gives, and whether finding a town fails. */
let zoneNames: string[];
let townFails: boolean;

beforeEach(() => {
  calls = [];
  town = { lat: -54.8, lon: -68.3, town: "Ushuaia", country: "Argentina", countryCode: "AR" };
  zoneNames = ["America/Argentina/Ushuaia"];
  townFails = false;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const [path = ""] = url.replace("/_manage/api", "").split("?");
    const at = `${init?.method ?? "GET"} ${path}`;
    const body = init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined;
    calls.push({ at: url, ...(body ? { body } : {}) });
    if (townFails) return Response.json({ error: "The tool stopped." }, { status: 500 });
    if (at === "GET /places/town" || at === "GET /places/near") return Response.json({ town });
    if (at === "POST /places/zones") return Response.json({ zones: ["-03:00"], names: zoneNames });
    return Response.json({ error: `no ${at}` }, { status: 404 });
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Draws one action over some pictures; what it held and whether it closed. */
const draw = (
  of: typeof ShiftTime | typeof SetPlace,
  pictures: readonly Picture[] = PICTURES,
  guesses?: ReadonlyMap<string, Guesses>,
) => {
  const onHold = vi.fn<(edits: readonly Held[], words: string) => void>();
  const onDone = vi.fn<() => void>();
  render(
    createElement(of, {
      spots: spotsOf(pictures),
      onHold,
      onDone,
      ...(guesses ? { guesses } : {}),
    }),
  );
  return { onHold, onDone };
};

/** A clock reading and zone. */
const at = (taken: string, zone?: string) => ({ taken, zone });

describe("a time in a row", { tags: ["smoke"] }, () => {
  test("is short, with its zone", () => {
    expect(shortTime("2024-12-24 09:39:00", "-03:00")).toBe("Dec 24 09:39 −03:00");
    expect(shortTime("2024-01-02 16:10:05")).toBe("Jan 2 16:10");
    expect(shortTime("soon")).toBe("soon");
  });
  test("moved, with the day and zone only where they change", () => {
    expect(
      movedText(at("2024-12-24 09:39:00", "-03:00"), at("2024-12-24 12:39:00", "-03:00")),
    ).toEqual(["09:39", "12:39"]);
    expect(movedText(at("2024-12-24 23:10:00"), at("2024-12-25 02:10:00"))).toEqual([
      "23:10",
      "Dec 25 02:10",
    ]);
    expect(movedText(at("2024-12-24 10:00:00"), at("2024-12-24 10:00:00", "-03:00"))).toEqual([
      "10:00",
      "10:00 −03:00",
    ]);
  });
});

describe("Shift time", { tags: ["smoke"] }, () => {
  test("previews the first three, then holds one edit a picture with a time", () => {
    const { onHold, onDone } = draw(ShiftTime);
    expect(screen.getByText("5 pictures")).toBeTruthy();
    const apply = screen.getByRole("button", { name: "Shift" });
    expect((apply as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText("+1h, -30m, +1d"), { target: { value: "+3h" } });
    expect(screen.getAllByText("13:00")).toHaveLength(2);
    expect(screen.getByText("14:30")).toBeTruthy();
    expect(screen.getByText("+2 more")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Shift 5" }));
    const [edits, words] = onHold.mock.calls[0] ?? [];
    expect(words).toBe("Time shifted for 5 pictures");
    expect(edits?.map((h) => h.edit)).toContainEqual({
      files: ["/p/b.jpg"],
      set: { taken: "2024-12-24 14:30:00" },
    });
    // The site's copy takes it as well.
    expect(edits?.map((h) => h.edit)).toContainEqual({
      files: [],
      cloud: [{ album: "a", entry: "9" }],
      set: { taken: "2024-12-24 13:00:00" },
    });
    expect(onDone).toHaveBeenCalled();
  });

  test("says when a shift isn't one, and Cancel closes it", () => {
    const { onHold, onDone } = draw(ShiftTime);
    const box = screen.getByPlaceholderText("+1h, -30m, +1d");
    fireEvent.change(box, { target: { value: "soon" } });
    fireEvent.submit(box.closest("form") as HTMLFormElement);
    expect(screen.getByRole("alert").textContent).toBe("Write a shift such as +1h or -30m.");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onHold).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalled();
  });

  test("gives a zone, keeping the moment or the clock", () => {
    const { onHold } = draw(ShiftTime, [pic("a.jpg", T), pic("b.jpg", { taken: T.taken })]);
    fireEvent.click(screen.getByRole("radio", { name: "Zone" }));
    const box = screen.getByPlaceholderText("-03:00 or America/Argentina/Ushuaia");
    fireEvent.change(box, { target: { value: "bogus" } });
    fireEvent.submit(box.closest("form") as HTMLFormElement);
    expect(screen.getByRole("alert").textContent).toContain("offset");
    fireEvent.change(box, { target: { value: "+01:00" } });
    // Keeping the moment, a picture with a zone moves its clock reading.
    expect(screen.getByText("14:00 +01:00")).toBeTruthy();
    expect(screen.getByText("10:00 −03:00")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Keep the clock" }));
    expect(
      screen.getByRole("button", { name: "The clock reading stays; the moment moves." }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Shift 2" }));
    expect(onHold.mock.calls[0]?.[0].map((h) => h.edit.set)).toEqual([
      { zone: "+01:00" },
      { zone: "+01:00" },
    ]);
  });

  test("takes each picture's zone from its place", async () => {
    const { onHold } = draw(ShiftTime, [pic("a.jpg", { taken: T.taken, lat: -54.8, lon: -68.3 })]);
    fireEvent.click(screen.getByRole("radio", { name: "Zone" }));
    fireEvent.click(screen.getByRole("button", { name: "Zone from each picture's place" }));
    await waitFor(() => expect(onHold).toHaveBeenCalled());
    expect(calls.at(-1)?.body).toEqual({
      points: [{ lat: -54.8, lon: -68.3, taken: T.taken }],
    });
    expect(onHold.mock.calls[0]?.[0][0]?.edit.set).toEqual({ zone: "-03:00" });
  });

  test("the zone it has, or a place with no zone, changes nothing", async () => {
    const { onHold } = draw(ShiftTime, [pic("a.jpg", { ...T, lat: -54.8, lon: -68.3 })]);
    fireEvent.click(screen.getByRole("radio", { name: "Zone" }));
    const box = screen.getByPlaceholderText("-03:00 or America/Argentina/Ushuaia");
    fireEvent.change(box, { target: { value: "-03:00" } });
    fireEvent.submit(box.closest("form") as HTMLFormElement);
    expect(screen.getByRole("alert").textContent).toBe("Nothing changes.");
    zoneNames = [""];
    fireEvent.click(screen.getByRole("button", { name: "Zone from each picture's place" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Nothing changes."));
    expect(onHold).not.toHaveBeenCalled();
  });

  test("with no place to read a zone from, nothing changes", () => {
    const { onHold } = draw(ShiftTime, [pic("c.jpg", T)]);
    fireEvent.click(screen.getByRole("radio", { name: "Zone" }));
    fireEvent.click(screen.getByRole("button", { name: "Zone from each picture's place" }));
    expect(screen.getByRole("alert").textContent).toBe("Nothing changes.");
    expect(onHold).not.toHaveBeenCalled();
  });

  test("a zone the pictures already have changes nothing", () => {
    draw(ShiftTime, [pic("a.jpg", T)]);
    fireEvent.click(screen.getByRole("radio", { name: "Zone" }));
    fireEvent.change(screen.getByPlaceholderText("-03:00 or America/Argentina/Ushuaia"), {
      target: { value: "-03:00" },
    });
    expect(screen.getByText("Nothing changes.")).toBeTruthy();
  });

  test("says so when none have a time", () => {
    draw(ShiftTime, [pic("n.jpg")]);
    expect(screen.getByText("None of these have a time to shift.")).toBeTruthy();
  });
});

describe("Set place", { tags: ["smoke"] }, () => {
  test("finds a town and puts every picture there, the site's copy by town alone", async () => {
    const { onHold, onDone } = draw(SetPlace, [pic("a.jpg"), site("e.jpg")]);
    const box = screen.getByPlaceholderText("Town, or lat, lon");
    fireEvent.change(box, { target: { value: "Ushuaia" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    await screen.findByText("Ushuaia, Argentina");
    expect(
      screen.getByRole("button", {
        name: "Pictures on the site only keep the town, not the exact spot.",
      }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Put 2 here" }));
    const [edits, words] = onHold.mock.calls[0] ?? [];
    expect(words).toBe("Place set for 2 pictures");
    expect(edits?.map((h) => h.edit)).toEqual([
      {
        files: ["/p/a.jpg"],
        set: {
          lat: "-54.8",
          lon: "-68.3",
          town: "Ushuaia",
          country: "Argentina",
          countryCode: "AR",
        },
        clear: ["state"],
      },
      {
        files: [],
        cloud: [{ album: "a", entry: "9" }],
        set: { town: "Ushuaia", country: "Argentina", countryCode: "AR" },
        clear: ["state"],
      },
    ]);
    expect(onDone).toHaveBeenCalled();
  });

  test("a point keeps the point typed, with the nearest town's names", async () => {
    draw(SetPlace, [pic("a.jpg")]);
    fireEvent.change(screen.getByPlaceholderText("Town, or lat, lon"), {
      target: { value: "-54.81, -68.31" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    await screen.findByText("Ushuaia, Argentina");
    expect(calls.at(-1)?.at).toContain("/places/near?lat=-54.81&lon=-68.31");
  });

  test("refuses a point no place on Earth has, and 0, 0, without asking for a town", async () => {
    draw(SetPlace, [pic("a.jpg")]);
    const box = screen.getByPlaceholderText("Town, or lat, lon");
    for (const value of ["91, 200", "0, 0"]) {
      const asked = calls.length;
      fireEvent.change(box, { target: { value } });
      fireEvent.click(screen.getByRole("button", { name: "Find" }));
      expect(screen.getByRole("alert").textContent).toBe("That is not a place on Earth.");
      expect(calls.length).toBe(asked);
      expect(screen.getByRole("button", { name: /^Put / })).toHaveProperty("disabled", true);
    }
  });

  test("says when no town has the name", async () => {
    town = null;
    draw(SetPlace, [pic("a.jpg")]);
    fireEvent.change(screen.getByPlaceholderText("Town, or lat, lon"), {
      target: { value: "Nowhere" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    expect((await screen.findByRole("alert")).textContent).toBe("No town called Nowhere.");
  });

  test("finds nothing typed; says why when the tool can't answer", async () => {
    townFails = true;
    draw(SetPlace, [pic("a.jpg")]);
    const box = screen.getByPlaceholderText("Town, or lat, lon");
    fireEvent.submit(box.closest("form") as HTMLFormElement);
    expect(calls).toEqual([]);
    fireEvent.change(box, { target: { value: "Ushuaia" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The tool stopped.");
  });

  test("accepts the pictures' best guesses at once", () => {
    const accept: Held[] = [{ title: "Place for a.jpg", edit: { files: ["/p/a.jpg"], set: {} } }];
    const { onHold } = draw(
      SetPlace,
      [pic("a.jpg")],
      new Map([["/p/a.jpg", { place: { how: "guess", text: "Ushuaia", reasons: [], accept } }]]),
    );
    fireEvent.click(screen.getByRole("button", { name: "Accept 1 guess" }));
    expect(onHold).toHaveBeenCalledWith(accept, "1 guess accepted");
  });
});
