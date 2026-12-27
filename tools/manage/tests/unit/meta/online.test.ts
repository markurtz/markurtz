// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Place names from the GeoNames web service, with a stubbed service: nothing here calls the network.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { GeoNamesService } from "../../../src/meta/online.ts";
import { tempFolder } from "../../helpers/temp.ts";

const SEARCHES_KEPT = 200;

const SPOTS_KEPT = 20_000;

const IN_FLIGHT = 2;

const DAY_LIMIT = 9000;

const HOUR_LIMIT = 900;

const scratch = (): string => tempFolder("online-");

const NEKO = {
  name: "Neko Harbor",
  lat: "-64.8383",
  lng: "-62.5327",
  fcode: "HBR",
  fcl: "H",
  countryName: "Antarctica",
  countryCode: "AQ",
};

/** A stub service: answers by path, and records each address asked. */
const stub = (answer: (path: string, url: URL) => unknown) => {
  const asked: URL[] = [];
  const fetcher = (async (input: string) => {
    const url = new URL(input);
    asked.push(url);
    return Response.json(answer(url.pathname.slice(1), url));
  }) as typeof fetch;
  return { asked, fetcher };
};

const service = (
  fetcher: typeof fetch,
  more: { account?: string | undefined; file?: string; now?: () => number } = {},
) =>
  new GeoNamesService({
    account: () => ("account" in more ? more.account : "someone"),
    file: more.file ?? join(scratch(), "names.json"),
    fetch: fetcher,
    ...(more.now ? { now: more.now } : {}),
  });

/** A nearby row of one kind, on the meridian of the point asked about. */
const row = (fcode: string, fcl: string, lat: number, name = fcode) => ({
  name,
  lat: String(lat),
  lng: "-68.3",
  fcode,
  fcl,
});

/** What names a point off Ushuaia when the service knows these places near it. */
const nameOf = (...geonames: unknown[]) =>
  service(stub(() => ({ geonames })).fetcher).nameAt({ lat: -54.8, lon: -68.3 });

describe("online place names", { tags: ["sanity"] }, () => {
  test("a spot's name is asked once, over https, with only the rounded point", async () => {
    const { asked, fetcher } = stub(() => ({ geonames: [NEKO] }));
    const file = join(scratch(), "names.json");
    const s = service(fetcher, { file });
    const [a, b] = await Promise.all([
      s.nameAt({ lat: -64.84012, lon: -62.53071 }),
      s.nameAt({ lat: -64.841, lon: -62.531 }),
    ]);
    expect(a).toMatchObject({ location: "Neko Harbor", country: "Antarctica", code: "HBR" });
    expect(b).toEqual(a);
    expect(asked).toHaveLength(1);
    const url = asked[0] as URL;
    expect(url.origin).toBe("https://secure.geonames.org");
    expect(url.pathname).toBe("/findNearbyJSON");
    expect(url.searchParams.get("lat")).toBe("-64.84");
    expect(url.searchParams.get("lng")).toBe("-62.53");
    expect(url.searchParams.getAll("featureClass")).toEqual(["P", "H", "T", "L", "S"]);
    expect(url.searchParams.get("username")).toBe("someone");
    expect([...new Set(url.searchParams.keys())].toSorted()).toEqual(
      ["featureClass", "lang", "lat", "lng", "maxRows", "radius", "style", "username"].toSorted(),
    );
    // Kept on disk: the next launch asks nothing.
    s.save();
    expect(JSON.parse(readFileSync(file, "utf8")).spots).toHaveLength(1);
    const again = stub(() => ({ geonames: [] }));
    expect(await service(again.fetcher, { file }).nameAt({ lat: -64.84, lon: -62.53 })).toEqual(a);
    expect(again.asked).toHaveLength(0);
  });

  test("only place-like kinds name a point, each within its distance", async () => {
    // A hotel next door never names it; a town 30 km off doesn't either; a bay 20 km off does.
    expect(
      await nameOf(row("HTL", "S", -54.8001), row("PPL", "P", -55.07), row("BAY", "H", -54.98)),
    ).toMatchObject({ location: "BAY", code: "BAY" });
    // The nearest for its kind wins: a harbour 1 km off over a town 10 km off.
    expect(
      await nameOf(row("PPLA", "P", -54.89, "Town"), row("HBR", "H", -54.809, "Harbour")),
    ).toMatchObject({ location: "Harbour" });
    // A town names a point as its town, with no named place.
    const town = await nameOf(row("PPLA", "P", -54.81, "Ushuaia"));
    expect(town).toMatchObject({ town: "Ushuaia" });
    expect(town).not.toHaveProperty("location");
  });

  test("at sea, nothing near: the ocean or sea it is in, for one credit more", async () => {
    const { asked, fetcher } = stub((path) =>
      path === "oceanJSON" ? { ocean: { name: "Drake Passage" } } : { geonames: [] },
    );
    expect(await service(fetcher).nameAt({ lat: -58, lon: -65 })).toMatchObject({
      location: "Drake Passage",
      code: "OCN",
    });
    expect(asked.map((u) => u.pathname)).toEqual(["/findNearbyJSON", "/oceanJSON"]);
    const none = stub(() => ({}));
    expect(await service(none.fetcher).nameAt({ lat: 10, lon: 10 })).toBeNull();
  });

  test("off without an account; offline or refused, it says so and keeps nothing", async () => {
    const { asked, fetcher } = stub(() => ({ geonames: [NEKO] }));
    const off = service(fetcher, { account: undefined });
    expect(off.state()).toBe("off");
    expect(await off.nameAt({ lat: 1, lon: 1 })).toBe("off");
    expect(await off.search("neko")).toBe("off");
    expect(asked).toHaveLength(0);
    const down = service((async () => {
      throw new Error("offline");
    }) as typeof fetch);
    expect(await down.nameAt({ lat: 1, lon: 1 })).toBe("unreachable");
    expect(down.kept({ lat: 1, lon: 1 })).toBeUndefined();
    const bad = service((async () => new Response("no", { status: 503 })) as typeof fetch);
    expect(await bad.nameAt({ lat: 1, lon: 1 })).toBe("unreachable");
    const odd = service((async () => Response.json({ status: { value: 10 } })) as typeof fetch);
    expect(await odd.nameAt({ lat: 1, lon: 1 })).toBe("unreachable");
  });

  test("it stops short of the hour's and the day's credits, and starts again after", async () => {
    let now = Date.UTC(2026, 11, 24, 10, 5);
    const { asked, fetcher } = stub(() => ({ geonames: [], ocean: null }));
    const s = service(fetcher, { now: () => now });
    // Each spot costs 4 for nearby and 1 for the ocean.
    const spots = Math.ceil(HOUR_LIMIT / 5);
    for (let i = 0; i < spots; i += 1)
      // oxlint-disable-next-line no-await-in-loop -- one spot after another, as credits are counted
      await s.nameAt({ lat: i / 10, lon: 0 });
    expect(s.state()).toBe("limit");
    expect(s.resumes()).toBe(Date.UTC(2026, 11, 24, 11));
    const before = asked.length;
    expect(await s.nameAt({ lat: 80, lon: 80 })).toBe("limit");
    expect(asked).toHaveLength(before);
    now = Date.UTC(2026, 11, 24, 11, 1);
    expect(s.state()).toBe("on");
    expect(DAY_LIMIT).toBeGreaterThan(HOUR_LIMIT);
  });

  test("when the service says its credits are used up, it rests until the hour turns", async () => {
    const now = Date.UTC(2026, 11, 24, 10, 5);
    const s = service(
      (async () =>
        Response.json({ status: { value: 19, message: "hourly limit" } })) as typeof fetch,
      { now: () => now },
    );
    expect(await s.nameAt({ lat: 1, lon: 1 })).toBe("limit");
    expect(s.resumes()).toBe(Date.UTC(2026, 11, 24, 11));
    // A name not asked for is asked again once it can be: nothing was kept.
    expect(s.kept({ lat: 1, lon: 1 })).toBeUndefined();
    const day = service((async () => Response.json({ status: { value: 18 } })) as typeof fetch, {
      now: () => now,
    });
    expect(await day.search("paris")).toBe("limit");
    expect(day.resumes()).toBe(now + 86_400_000);
  });

  test("the day's credits used, read from the file, rest it until the day turns", async () => {
    const now = Date.UTC(2026, 11, 24, 10, 5);
    const file = join(scratch(), "names.json");
    const hour = Date.UTC(2026, 11, 24, 10);
    writeFileSync(
      file,
      JSON.stringify({ use: { hour, inHour: 0, day: "2026-12-24", inDay: DAY_LIMIT } }),
    );
    const s = service(stub(() => ({})).fetcher, { file, now: () => now });
    expect(s.state()).toBe("limit");
    expect(s.resumes()).toBe(Date.UTC(2026, 11, 25));
    expect(service(stub(() => ({})).fetcher).resumes()).toBeUndefined();
  });

  test("calls waiting their turn stop once the credits run out meanwhile", async () => {
    const now = Date.UTC(2026, 11, 24, 10, 5);
    const file = join(scratch(), "names.json");
    const hour = Date.UTC(2026, 11, 24, 10);
    // Room for three nearby calls: two fly first and the other two wait their turn. The third
    // spends the last credits, so the fourth, though it was let in to wait, asks nothing.
    writeFileSync(
      file,
      JSON.stringify({ use: { hour, inHour: HOUR_LIMIT - 12, day: "2026-12-24", inDay: 0 } }),
    );
    const { asked, fetcher } = stub(() => ({ geonames: [] }));
    const s = service(fetcher, { file, now: () => now });
    const got = await Promise.all(
      Array.from({ length: 4 }, (_, i) => s.nameAt({ lat: i, lon: 0 })),
    );
    expect(got).toEqual(["limit", "limit", "limit", "limit"]);
    expect(asked.map((u) => u.pathname)).toEqual([
      "/findNearbyJSON",
      "/findNearbyJSON",
      "/findNearbyJSON",
    ]);
  });

  test("the ocean asked at the limit says so; a row with no point is no place", async () => {
    const { fetcher } = stub((path) =>
      path === "oceanJSON"
        ? { status: { value: 19 } }
        : { geonames: [{ name: "Nowhere", lat: "", lng: "x", fcl: "P", fcode: "PPL" }] },
    );
    expect(await service(fetcher).nameAt({ lat: -58, lon: -65 })).toBe("limit");
  });

  test("a kept file that isn't what it wrote starts with nothing kept", async () => {
    const { asked, fetcher } = stub(() => ({ geonames: [NEKO] }));
    for (const kept of ["null", '{"spots":null}', '{"spots":"x"}']) {
      const file = join(scratch(), "names.json");
      writeFileSync(file, kept);
      // oxlint-disable-next-line no-await-in-loop -- one file after another
      expect(await service(fetcher, { file }).nameAt({ lat: -64.84, lon: -62.53 })).toMatchObject({
        location: "Neko Harbor",
      });
    }
    expect(asked).toHaveLength(3);
  });

  test("keeps at most its limit of spots, the least recently asked going first", async () => {
    const file = join(scratch(), "names.json");
    const spots = Array.from({ length: SPOTS_KEPT }, (_, i) => [`s${i}`, null]);
    writeFileSync(file, JSON.stringify({ spots }));
    const { fetcher } = stub(() => ({ geonames: [NEKO] }));
    const s = service(fetcher, { file });
    await s.nameAt({ lat: 1, lon: 1 });
    s.save();
    const kept = JSON.parse(readFileSync(file, "utf8")).spots as [string, unknown][];
    expect(kept).toHaveLength(SPOTS_KEPT);
    expect(kept[0]?.[0]).toBe("s1");
    expect(kept.at(-1)?.[0]).toBe("1.00,1.00");
  });

  test("searches are asked once a session, and never kept on disk", async () => {
    const { asked, fetcher } = stub(() => ({
      geonames: [
        { ...NEKO },
        { name: "Paris", lat: "48.85", lng: "2.35", fcl: "P", fcode: "PPLC" },
      ],
    }));
    const file = join(scratch(), "names.json");
    const s = service(fetcher, { file });
    const got = await s.search(" Neko ");
    expect(got).toHaveLength(2);
    expect(got[1]).toMatchObject({ town: "Paris" });
    expect(await s.search("neko")).toBe(got);
    expect(asked).toHaveLength(1);
    expect(asked[0]?.pathname).toBe("/searchJSON");
    expect(asked[0]?.searchParams.get("q")).toBe("Neko");
    s.save();
    expect(JSON.parse(readFileSync(file, "utf8")).spots).toEqual([]);
    // Nothing typed asks nothing; another limit is another question; only so many are kept.
    expect(await s.search("   ")).toEqual([]);
    expect(asked).toHaveLength(1);
    await s.search("neko", 3);
    expect(asked).toHaveLength(2);
    expect(asked[1]?.searchParams.get("maxRows")).toBe("3");
    await Promise.all(Array.from({ length: SEARCHES_KEPT }, (_, i) => s.search(`place ${i}`)));
    const before = asked.length;
    await s.search("neko");
    expect(asked).toHaveLength(before + 1);
  });

  test("a name looked up just before the tool stops is written as it stops", async () => {
    const { fetcher } = stub(() => ({ geonames: [NEKO] }));
    const file = join(scratch(), "names.json");
    const s = service(fetcher, { file });
    // Nothing waiting writes nothing.
    s.flush();
    expect(existsSync(file)).toBe(false);
    await s.nameAt({ lat: -64.84, lon: -62.53 });
    s.flush();
    expect(JSON.parse(readFileSync(file, "utf8")).spots).toHaveLength(1);
  });

  test("at most a few calls at once; the rest wait their turn", async () => {
    let flying = 0;
    let most = 0;
    const s = service((async () => {
      flying += 1;
      most = Math.max(most, flying);
      await new Promise((r) => setTimeout(r, 5));
      flying -= 1;
      return Response.json({ geonames: [NEKO] });
    }) as typeof fetch);
    await Promise.all(Array.from({ length: 8 }, (_, i) => s.nameAt({ lat: i, lon: 0 })));
    expect(most).toBe(IN_FLIGHT);
  });

  test("spots are a grid about 1 km across, the point a lookup sends", async () => {
    const { asked, fetcher } = stub(() => ({ geonames: [NEKO] }));
    const s = service(fetcher);
    await s.nameAt({ lat: -64.8401, lon: -62.5307 });
    await s.nameAt({ lat: 0.004, lon: 0.026 });
    // A few hundred meters on is the same spot, asked already.
    await s.nameAt({ lat: -64.8399, lon: -62.5312 });
    const sent = asked.map((u) => `${u.searchParams.get("lat")},${u.searchParams.get("lng")}`);
    expect([...new Set(sent)]).toEqual(["-64.84,-62.53", "0,0.03"]);
    expect(sent.filter((spot) => spot === "-64.84,-62.53")).toHaveLength(1);
  });
});
