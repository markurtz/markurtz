// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
// @vitest-environment jsdom

// A place's line: name and point together, short for a row and whole for a screen, with where it
// came from in its hover; never "X km from" a town.
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, test } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import {
  degreesOf,
  lineOf,
  namesOf,
  placeLine,
} from "../../../../../src/site/panel/places/line.ts";
import { PlaceLabel } from "../../../../../src/site/panel/places/PlaceLabel.tsx";

const pic = (facts: Record<string, unknown>): Picture => ({ id: "a", facts }) as unknown as Picture;
const NEKO = {
  lat: -64.8433,
  lon: -62.5289,
  location: "Neko Harbor",
  country: "Antarctica",
  countryCode: "AQ",
};

afterEach(cleanup);

describe("a place's line", { tags: ["smoke"] }, () => {
  test("names and point, short and whole", () => {
    expect(degreesOf({ lat: -54.79, lon: 68.3 })).toBe("54.79°S 68.30°E");
    expect(
      namesOf({
        town: "Ushuaia",
        state: "Tierra del Fuego",
        country: "Argentina",
        countryCode: "AR",
      }),
    ).toEqual({
      short: "Ushuaia, AR",
      whole: "Ushuaia, Tierra del Fuego, Argentina",
    });
    expect(namesOf({ state: "Antarctica", country: "Antarctica" }).whole).toBe("Antarctica");
    // A region alone is a place: its line says it, with no guess in its stead.
    const guess = { how: "guess", text: "Ushuaia", name: "Ushuaia", reasons: [] } as never;
    expect(placeLine(pic({ state: "Tierra del Fuego" }), { guess }).short).toBe("Tierra del Fuego");
    // With no town, the region alone, once.
    expect(namesOf({ state: "Antarctica", country: "Antarctica" }).short).toBe("Antarctica");
    expect(lineOf(NEKO, "file")).toEqual({
      short: "Neko Harbor, AQ · 64.8°S 62.5°W",
      whole: "Neko Harbor, Antarctica · 64.84°S 62.53°W",
      names: { short: "Neko Harbor, AQ", whole: "Neko Harbor, Antarctica" },
      pointText: { short: "64.8°S 62.5°W", whole: "64.84°S 62.53°W" },
      name: "Neko Harbor",
      point: { lat: -64.8433, lon: -62.5289 },
      source: "file",
      sourceText: "From GPS in the file",
    });
    expect(lineOf({ lat: "-58", lon: "-65" }).short).toBe("58.0°S 65.0°W");
    expect(lineOf({}).short).toBe("No place");
  });

  test("a picture's: from its file, set by you, or its guess when it has none", () => {
    expect(placeLine(pic(NEKO)).source).toBe("file");
    expect(placeLine(pic(NEKO), { yours: true }).source).toBe("you");
    expect(placeLine(pic({ country: "Chile" })).source).toBeUndefined();
    const guess = {
      how: "guess",
      text: "Ushuaia",
      name: "Ushuaia",
      reasons: [],
      at: { lat: -54.8, lon: -68.3 },
    } as never;
    expect(placeLine(pic({}), { guess })).toMatchObject({
      short: "Ushuaia",
      whole: "Ushuaia · 54.80°S 68.30°W",
      names: { short: "Ushuaia", whole: "Ushuaia" },
      pointText: { whole: "54.80°S 68.30°W" },
      name: "Ushuaia",
      source: "guess",
    });
    // A guess that is a point alone says the point, once.
    const bare = {
      how: "guess",
      text: "54.80°S 68.30°W",
      reasons: [],
      at: { lat: -54.8, lon: -68.3 },
    } as never;
    expect(placeLine(pic({}), { guess: bare })).toMatchObject({
      short: "54.80°S 68.30°W",
      whole: "54.80°S 68.30°W",
      names: { short: "", whole: "" },
    });
    // The track is its source by the fill's own mark, whatever the hover's words say.
    const tracked = { how: "auto", text: "Ushuaia", name: "Ushuaia", reasons: [], track: true };
    expect(placeLine(pic({}), { guess: tracked as never })).toMatchObject({
      source: "track",
      short: "Ushuaia",
      whole: "Ushuaia",
    });
    expect(
      placeLine(pic({}), {
        guess: { how: "auto", text: "X", reasons: ["From your track"] } as never,
      }).source,
    ).toBe("file");
    expect(
      placeLine(pic({}), { guess: { how: "auto", text: "X", reasons: [] } as never }).source,
    ).toBe("file");
    expect(placeLine(pic({})).short).toBe("No place");
  });

  test("drawn: names bold, point apart, a spark or a ? saying where it came from", () => {
    render(createElement(PlaceLabel, { line: lineOf(NEKO, "file") }));
    expect(screen.getByText("Neko Harbor, AQ").tagName).toBe("B");
    expect(screen.getByText("64.8°S 62.5°W").className).toBe("pl-pt");
    expect(
      screen.getByRole("button", { name: /From GPS in the file · Neko Harbor, Antarctica/ }),
    ).toBeTruthy();
    cleanup();
    render(createElement(PlaceLabel, { line: lineOf({ lat: 1, lon: 2 }, "guess"), whole: true }));
    expect(screen.getByText("?")).toBeTruthy();
    expect(screen.getByText("1.00°N 2.00°E").className).toBe("pl-pt");
    cleanup();
    // A guessed place's name is the name, bold, and a name with " · " in it stays one name.
    const guess = { how: "guess", text: "Ushuaia", name: "Ushuaia", reasons: [] } as never;
    render(createElement(PlaceLabel, { line: placeLine(pic({}), { guess }) }));
    expect(screen.getByText("Ushuaia").tagName).toBe("B");
    cleanup();
    render(createElement(PlaceLabel, { line: lineOf({ location: "Café · Bar", lat: 1, lon: 2 }) }));
    expect(screen.getByText("Café · Bar").tagName).toBe("B");
    expect(screen.getByText("1.0°N 2.0°E").className).toBe("pl-pt");
    cleanup();
    render(createElement(PlaceLabel, { line: lineOf({}) }));
    expect(screen.getByText("No place").className).toBe("pl-pt");
    cleanup();
    render(createElement(PlaceLabel, { line: lineOf({}), whole: true }));
    expect(screen.getByText("No place").className).toBe("pl-pt");
    cleanup();
    render(createElement(PlaceLabel, { line: lineOf({ country: "Chile" }, "you") }));
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Chile").tagName).toBe("B");
  });
});
