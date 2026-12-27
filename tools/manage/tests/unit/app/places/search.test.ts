// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Finding a place by name as it is typed, over a stand-in place service: places set by hand
// first, then countries, then the service's answers; "Paris", "London" and "São Paulo" found with
// no country; accents and case don't matter; what isn't used isn't kept.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { PlaceSearch } from "../../../../src/app/places/search.ts";
import type { GeoNamesService, Named, NotNow } from "../../../../src/meta/online.ts";
import { tempFolder } from "../../../helpers/temp.ts";

const REMEMBER_MAX = 500;

/** A typed name with its accents and case taken off, as the service matches it. */
const plain = (text: string): string =>
  text.normalize("NFD").replaceAll(/\p{M}/gu, "").toLowerCase().trim();

/** Big cities, as the service answers a name with no country. */
const CITIES: Record<string, Named[]> = {
  paris: [
    {
      town: "Paris",
      state: "Île-de-France",
      country: "France",
      countryCode: "FR",
      at: { lat: 48.85, lon: 2.35 },
      code: "PPLC",
    },
    {
      town: "Paris",
      state: "Texas",
      country: "United States",
      countryCode: "US",
      at: { lat: 33.66, lon: -95.56 },
      code: "PPLA2",
    },
  ],
  london: [
    {
      town: "London",
      state: "England",
      country: "United Kingdom",
      countryCode: "GB",
      at: { lat: 51.51, lon: -0.13 },
      code: "PPLC",
    },
  ],
  "sao paulo": [
    {
      town: "São Paulo",
      state: "São Paulo",
      country: "Brazil",
      countryCode: "BR",
      at: { lat: -23.55, lon: -46.64 },
      code: "PPLA",
    },
  ],
  neko: [
    {
      location: "Neko Harbor",
      country: "Antarctica",
      countryCode: "AQ",
      at: { lat: -64.84, lon: -62.53 },
      code: "HBR",
    },
  ],
};

let dir: string;
let answer: NotNow | undefined;
let asked: string[];
const service = {
  search: vi.fn<(q: string, n?: number) => Promise<Named[] | NotNow>>(async (q) => {
    asked.push(q);
    return answer ?? CITIES[plain(q.split(",")[0] ?? "")] ?? [];
  }),
} as unknown as GeoNamesService;

const regions = () => [
  { name: "Antarctica", lat: -80, lon: 0, country: "Antarctica" },
  { name: "Argentina", lat: -34, lon: -64, country: "Argentina" },
];

beforeEach(() => {
  dir = tempFolder("places-search-");
  answer = undefined;
  asked = [];
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** A search; "none" has no place service. */
const make = (online: GeoNamesService | "none" = service) =>
  new PlaceSearch({
    regions,
    ...(online === "none" ? {} : { online }),
    rememberFile: join(dir, "places", "yours.json"),
  });

describe("finding a place", { tags: ["smoke"] }, () => {
  test("Paris, London and São Paulo with no country, the best known first", async () => {
    const search = make();
    const paris = await search.search("Paris", true);
    expect(paris.places.map((p) => [p.name, p.country])).toEqual([
      ["Paris", "France"],
      ["Paris", "United States"],
    ]);
    expect(paris.places[0]).toMatchObject({ kind: "town", town: "Paris", feature: "PPLC" });
    expect((await search.search("london", true)).places[0]?.country).toBe("United Kingdom");
    // No accents typed: the same place.
    expect((await search.search("Sao Paulo", true)).places[0]?.name).toBe("São Paulo");
  });

  test("a named place is a place, with no town", async () => {
    const [neko] = (await make().search("Neko", true)).places;
    expect(neko).toEqual({
      kind: "named",
      name: "Neko Harbor",
      lat: -64.84,
      lon: -62.53,
      country: "Antarctica",
      countryCode: "AQ",
      feature: "HBR",
    });
  });

  test("countries at once; the service only online and from three letters", async () => {
    const search = make();
    expect((await search.search("Ant")).places).toMatchObject([
      { kind: "region", name: "Antarctica" },
    ]);
    expect(asked).toEqual([]);
    await search.search("Ar", true);
    expect(asked).toEqual([]);
    expect((await search.search("   ")).places).toEqual([]);
  });

  test("says why the service didn't answer, and still gives what is here", async () => {
    answer = "limit";
    expect(await make().search("Argentina", true)).toEqual({
      places: [expect.objectContaining({ kind: "region", name: "Argentina" })],
      offline: "limit",
    });
    expect((await make("none").search("Paris", true)).offline).toBe("off");
  });

  test("a place set by hand comes first, once, and is kept; others are not", async () => {
    const search = make();
    search.remember({ name: "Paris", lat: 48.86, lon: 2.34, country: "France", town: "Paris" }, 1);
    search.remember({ name: "  ", lat: 0, lon: 0 });
    const found = await search.search("paris", true);
    expect(found.places.map((p) => [p.kind, p.country])).toEqual([
      ["yours", "France"],
      ["town", "United States"],
    ]);
    // Only what was set by hand is on disk: the service's answers are not.
    const kept = JSON.parse(readFileSync(join(dir, "places", "yours.json"), "utf8")) as unknown[];
    expect(kept).toEqual([
      { name: "Paris", lat: 48.86, lon: 2.34, town: "Paris", country: "France", used: 1 },
    ]);
    // Read again from disk, the words after a comma narrow it to its country.
    const again = make("none");
    expect((await again.search("Paris, France")).places).toHaveLength(1);
    expect((await again.search("Paris, Texas")).places).toEqual([]);
    expect(await again.locate("Paris")).toEqual({ lat: 48.86, lon: 2.34 });
    expect(await again.locate("Pari")).toBeUndefined();
  });

  test("a later word of a name matches too, after a name's start", async () => {
    const search = make("none");
    search.remember({ name: "Neko Harbor", lat: -64.84, lon: -62.53 });
    search.remember({ name: "Harbor Point", lat: -64.8, lon: -63.5 });
    expect((await search.search("harb")).places.map((p) => p.name)).toEqual([
      "Harbor Point",
      "Neko Harbor",
    ]);
  });

  test("remembers the most recently used, up to a limit", () => {
    const search = make("none");
    for (let i = 0; i <= REMEMBER_MAX; i += 1)
      search.remember({ name: `Spot ${i}`, lat: 1, lon: 1 }, i);
    search.remember({ name: "spot 3", lat: 2, lon: 2 }, 9999);
    const yours = search.yours();
    expect(yours).toHaveLength(REMEMBER_MAX);
    expect(yours[0]).toMatchObject({ name: "spot 3", lat: 2 });
    expect(yours.some((r) => r.name === "Spot 0")).toBe(false);
  });

  test("a remembered file that can't be read is none", async () => {
    const file = join(dir, "yours.json");
    writeFileSync(file, "{not json");
    expect(new PlaceSearch({ regions, rememberFile: file }).yours()).toEqual([]);
    writeFileSync(file, JSON.stringify({ a: 1 }));
    expect(new PlaceSearch({ regions, rememberFile: file }).yours()).toEqual([]);
    writeFileSync(
      file,
      JSON.stringify([{ name: "ok", lat: 1, lon: 2, used: 1 }, { name: 3 }, null]),
    );
    expect(new PlaceSearch({ regions, rememberFile: file }).yours()).toHaveLength(1);
  });
});
