// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { describe, expect, test } from "vitest";
import type { Picture } from "../../../../../src/app/albums/types.ts";
import {
  barOf,
  cameraOf,
  groupsOf,
  needsPlace,
  passes,
  placeOf,
  stateOf,
  timeOf,
} from "../../../../../src/site/panel/pictures/shape.ts";
import { fillKind } from "../../../../../src/site/panel/pictures/stages.ts";

const ALBUM = "studio/albums/drake";
const JUDGE = { album: ALBUM, placed: true, wantsAlt: true };

/** A picture with files here, with these facts and these fields besides. */
const picture = (
  id: string,
  facts: Record<string, unknown> = {},
  more: Record<string, unknown> = {},
): Picture =>
  ({
    id: `/f/${id}`,
    where: "local",
    facts: { who: [], what: [], scene: [], keywords: [], ...facts },
    stack: { files: [{ file: `/f/${id}`, name: id }], standings: [], sources: [] },
    ...more,
  }) as unknown as Picture;

/** The names of some pictures, in their order. */
const names = (xs: readonly { picture: Picture }[]) => xs.map((x) => x.picture.id.slice(3));

/** The names of some pictures as the views list them, ungrouped, in a sort's order. */
const inOrder = (items: Parameters<typeof groupsOf>[0], sort: Parameters<typeof groupsOf>[2]) =>
  names(groupsOf(items, "none", sort)[0]?.items ?? []);

const FULL = { alt: "Ice", taken: "2024:12:24 10:18:00", zone: "-03:00", town: "Ushuaia" };

describe("what a page asks of its pictures", { tags: ["smoke"] }, () => {
  test("a time and a place, except on Home, a talk's and a post's pages", () => {
    expect(needsPlace(ALBUM)).toBe(true);
    expect(needsPlace("home")).toBe(false);
    expect(needsPlace("blog/posts/a-post")).toBe(false);
  });
});

describe("a picture's state", { tags: ["smoke"] }, () => {
  test("ticked or not, leaving, or fixed; what it needs only if it goes", () => {
    expect(stateOf(picture("a.jpg", FULL, { mark: "new" }), JUDGE)).toEqual({
      on: true,
      canTick: true,
      lives: "mac",
      sync: "new",
      needs: [],
    });
    const bare = stateOf(
      picture("b.jpg", { taken: "2024:12:24 10:18:00" }, { mark: "new" }),
      JUDGE,
    );
    expect(bare.sync).toBe("blocked");
    // A place is never a need: the site shows a picture without one.
    expect(bare.needs).toEqual(["zone", "words"]);
    expect(bare.syncWhy).toBe("Needs a zone and words");
    const skipped = stateOf(picture("c.jpg", {}, { outOf: "skip" }), JUDGE);
    expect(skipped).toMatchObject({ on: false, canTick: true, needs: [] });
    expect(skipped.offWhy).toBe("Not ticked");
    const ruled = stateOf(
      picture("d.jpg", FULL, {
        stack: {
          files: [{ file: "/f/d.jpg", name: "d.jpg" }],
          standings: [{ to: ALBUM, status: "not selected" }],
          sources: [],
        },
      }),
      JUDGE,
    );
    // No rule picks a picture: one the album doesn't list is unticked, like any other.
    expect(ruled).toMatchObject({ on: false, canTick: true, offWhy: "Not ticked" });
    expect(stateOf(picture("e.jpg", FULL, { mark: "leaving" }), JUDGE).offWhy).toBe(
      "Unticked: leaves the site at Publish",
    );
    // On the site only, it can't be left off here; a standing the sync blocks says why.
    const site = picture("f.jpg", FULL, { where: "cloud", stack: undefined });
    expect(stateOf(site, JUDGE)).toMatchObject({ on: true, canTick: false, lives: "site" });
    const held = picture("g.jpg", FULL, {
      stack: {
        files: [{ file: "/f/g.jpg", name: "g.jpg" }],
        standings: [{ to: ALBUM, status: "blocked", why: ["no rights"] }],
        sources: [],
      },
    });
    expect(stateOf(held, JUDGE)).toMatchObject({ sync: "blocked", syncWhy: "no rights" });
    // Held edits and accepted guesses count: a file the sync blocks for gaps the held facts fill
    // goes as it will be, new or changed; a gap still missing is said in the panel's words.
    const filled = (id: string, facts: Record<string, unknown>, where = "local") =>
      picture(id, facts, {
        where,
        stack: {
          files: [{ file: `/f/${id}`, name: id }],
          standings: [{ to: ALBUM, status: "blocked", why: ["no place", "no alt text"] }],
          sources: [],
        },
      });
    expect(stateOf(filled("i.jpg", FULL), JUDGE)).toMatchObject({ sync: "new", needs: [] });
    expect(stateOf(filled("j.jpg", FULL, "both"), JUDGE)).toMatchObject({ sync: "changed" });
    expect(stateOf(filled("k.jpg", FULL), JUDGE).syncWhy).toBeUndefined();
    const { town: _t, ...noTown } = FULL;
    // A picture with no place goes: a place is never asked for.
    expect(stateOf(filled("l.jpg", noTown), JUDGE)).toMatchObject({ sync: "new", needs: [] });
    expect(stateOf(filled("n.jpg", { ...noTown, location: "Neko Harbor" }), JUDGE)).toMatchObject({
      sync: "new",
      needs: [],
    });
    const unreleased = picture("m.jpg", FULL, {
      stack: {
        files: [{ file: "/f/m.jpg", name: "m.jpg" }],
        standings: [{ to: ALBUM, status: "blocked", why: ["no alt text", "no release for Ana"] }],
        sources: [],
      },
    });
    expect(stateOf(unreleased, JUDGE)).toMatchObject({
      sync: "blocked",
      syncWhy: "Needs a release for Ana",
    });
    // A client gallery asks for no words, and no place.
    expect(
      stateOf(picture("h.jpg", {}, { mark: "new" }), { ...JUDGE, placed: false, wantsAlt: false })
        .needs,
    ).toEqual([]);
  });
});

/** Every set that can be made of some things, the empty one too. */
const sets = <T>(all: readonly T[]): T[][] => {
  let got: T[][] = [[]];
  for (const x of all) got = got.concat(got.map((g) => [...g, x]));
  return got;
};

/** A picture in the page's record here, as number 3: made, with its web copies. */
const made = (more: Record<string, unknown> = {}, facts: Record<string, unknown> = FULL) =>
  picture("a.jpg", facts, {
    where: "both",
    cloud: { ref: { album: ALBUM, entry: "3" }, name: "a.jpg", kind: "image" },
    standing: { state: "on", ticked: true },
    ...more,
  });

describe("a picture whose web copies wait for Publish", { tags: ["sanity"] }, () => {
  test("still goes up: the live site doesn't have it yet", () => {
    expect(stateOf(made(), JUDGE).sync).toBeUndefined();
    expect(stateOf(made(), { ...JUDGE, waiting: new Set([3]) }).sync).toBe("new");
    // Another picture's number, or one unticked since, says nothing of this one.
    expect(stateOf(made(), { ...JUDGE, waiting: new Set([4]) }).sync).toBeUndefined();
    const off = made({ standing: { state: "off", ticked: false, off: "leaving" } });
    expect(stateOf(off, { ...JUDGE, waiting: new Set([3]) }).sync).toBeUndefined();
  });

  test("is blocked only when the album's check blocks it, not for waiting", () => {
    const { alt: _a, ...bare } = FULL;
    const judge = { ...JUDGE, waiting: new Set([3]) };
    expect(stateOf(made({}, bare), judge).sync).toBe("new");
    const held = made({ standing: { state: "blocked", ticked: true, why: ["no alt text"] } }, bare);
    expect(stateOf(held, judge)).toMatchObject({ sync: "blocked", syncWhy: "Needs words" });
  });
});

/** A picture's word at a glance, blocked with these gaps in its facts and the sync's reasons. */
const glance = (gaps: readonly ("taken" | "zone" | "alt")[], why: readonly string[]) => {
  const facts = Object.fromEntries(
    Object.entries(FULL).filter(([fact]) => !(gaps as readonly string[]).includes(fact)),
  );
  return stateOf(
    picture("a.jpg", facts, { standing: { state: "blocked", ticked: true, why } }),
    JUDGE,
  ).syncWord;
};

describe("a blocked picture's word at a glance", { tags: ["smoke"] }, () => {
  /** The longest the word may be: it has a tile's width, and the hover has the rest. */
  const LONGEST = 24;
  const GAPS = ["taken", "zone", "alt"] as const;
  const RELEASE = "no release for Ana Maria de la Cruz";
  const LIGHTROOM = "needs an export from Lightroom (Sync never sends a RAW)";
  const CAMERA_360 = "needs an export (360 camera file)";
  const JPEG = "needs a JPEG export for the site";
  const RIGHTS = "no rights";

  test("is its first need, and how many more the hover names", () => {
    expect(glance(["alt"], [])).toBe("Needs words");
    expect(glance(["zone", "alt"], [])).toBe("Needs a zone +1");
    // What typing can't fix comes first.
    expect(glance(["taken", "alt"], [LIGHTROOM])).toBe("Needs an export +2");
    expect(glance([], [RELEASE])).toBe("Needs a release");
    expect(glance([], [LIGHTROOM])).toBe("Needs an export");
    expect(glance([], [CAMERA_360, JPEG])).toBe("Needs an export +1");
    expect(glance([], [RIGHTS])).toBe("Blocked");
  });

  test("stays short for every reason and every combination of them", () => {
    // Every set of gaps with every set of the sync's other reasons.
    for (const gaps of sets(GAPS))
      for (const why of sets([RELEASE, LIGHTROOM, CAMERA_360, JPEG, RIGHTS]))
        expect((glance(gaps, why) ?? "").length).toBeLessThanOrEqual(LONGEST);
  });

  test("goes with the reasons whole on a picture's state", () => {
    const { town: _t, alt: _a, ...bare } = FULL;
    const raw = picture("IMG_1.CR3", bare, {
      stack: {
        files: [{ file: "/f/IMG_1.CR3", name: "IMG_1.CR3" }],
        standings: [
          {
            to: ALBUM,
            status: "blocked",
            why: [
              "no place",
              "no alt text",
              "needs an export from Lightroom (Sync never sends a RAW)",
            ],
          },
        ],
        sources: [],
      },
      standing: {
        state: "blocked",
        ticked: true,
        why: ["no alt text", "needs an export from Lightroom (Sync never sends a RAW)"],
      },
    });
    expect(stateOf(raw, JUDGE)).toMatchObject({
      sync: "blocked",
      syncWhy: "Needs words; needs an export from Lightroom (Sync never sends a RAW)",
      syncWord: "Needs an export +1",
    });
  });
});

describe("the views' order", { tags: ["smoke"] }, () => {
  const a = picture("a.jpg", { ...FULL, rating: 2 });
  const b = picture("b.jpg", {
    ...FULL,
    taken: "2024:12:25 09:00:00",
    town: "Port Lockroy",
    rating: 5,
  });
  const c = picture("c.jpg", { alt: "Sea" });
  const items = [b, c, a].map((p) => ({ picture: p, state: stateOf(p, JUDGE) }));
  const sectionOf = (p: Picture) => (p.id === c.id ? "Sea" : "Land");

  test("a time whole, beside its day, or short", () => {
    expect(timeOf(a)).toBe("Dec 24, 10:18 \u221203:00");
    expect(timeOf(a, "zone")).toBe("10:18 \u221203:00");
    expect(timeOf(a, "short")).toBe("10:18");
    expect(timeOf(c)).toBe("");
  });

  test("sorted by time, name, rating or state, ties as they came", () => {
    expect(inOrder(items, "time")).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
    expect(inOrder(items, "name")).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
    expect(inOrder(items, "rating")).toEqual(["b.jpg", "a.jpg", "c.jpg"]);
    expect(inOrder(items, "state")).toEqual(["c.jpg", "b.jpg", "a.jpg"]);
  });

  test("grouped by day, its place beside it, by place, or none; what has none comes last", () => {
    expect(groupsOf(items, "day", "time").map((g) => [g.title, g.more, g.items.length])).toEqual([
      ["Day 1 · Tue, Dec 24", "Ushuaia", 1],
      ["Day 2 · Wed, Dec 25", "Port Lockroy", 1],
      ["No time", undefined, 1],
    ]);
    // A list that spans years says each day's year.
    const old = picture("o.jpg", { ...FULL, taken: "1970:01:01 00:00:00" });
    const spans = [...items, { picture: old, state: stateOf(old, JUDGE) }];
    expect(groupsOf(spans, "day", "time").map((g) => g.title)).toEqual([
      "Day 1 · Thu, Jan 1, 1970",
      "Day 2 · Tue, Dec 24, 2024",
      "Day 3 · Wed, Dec 25, 2024",
      "No time",
    ]);
    expect(groupsOf(items, "place", "time").map((g) => g.title)).toEqual([
      "Ushuaia",
      "Port Lockroy",
      "No place",
    ]);
    expect(groupsOf(items, "none", "name").map((g) => g.items.length)).toEqual([3]);
    // Sections in the page's order.
    expect(
      groupsOf(items, "section", "time", sectionOf, ["Sea", "Land"]).map((g) => g.title),
    ).toEqual(["Sea", "Land"]);
    // A section the page's order doesn't name goes after those it does, not ahead of the first.
    expect(groupsOf(items, "section", "time", sectionOf, ["Land"]).map((g) => g.title)).toEqual([
      "Land",
      "Sea",
    ]);
  });

  test("filtered by what Fill in shows, or a search over names, words, places and tags", () => {
    const [x] = items as [(typeof items)[number]];
    const none = new Map();
    expect(passes(x, {}, none)).toBe(true);
    expect(passes(x, { fill: fillKind(x, none) }, none)).toBe(true);
    expect(passes(x, { fill: fillKind(x, none) === "done" ? "needs" : "done" }, none)).toBe(false);
    expect(passes(x, { search: "lockroy" }, none)).toBe(true);
    expect(passes(x, { search: "ushuaia" }, none)).toBe(false);
  });
});

describe("a picture's facts, read as they come", { tags: ["sanity"] }, () => {
  test("a picture only the site has says its camera", () => {
    const site = {
      ...picture("a.jpg"),
      stack: undefined,
      where: "cloud",
      cloud: {
        ref: { album: "drake", entry: "1" },
        name: "a.jpg",
        kind: "photo",
        camera: "EOS R8",
      },
    } as unknown as Picture;
    expect(cameraOf(site)).toBe("EOS R8");
    expect(cameraOf(picture("b.jpg"))).toBeUndefined();
  });

  test("a time written with a T keeps its clock", () => {
    const p = picture("a.jpg", { taken: "2024-12-24T10:18:00", zone: "-03:00" });
    expect(timeOf(p, "short")).toBe("10:18");
    expect(timeOf(p, "zone")).toBe("10:18 \u221203:00");
    expect(timeOf(p)).toBe(
      timeOf(picture("b.jpg", { taken: "2024-12-24 10:18:00", zone: "-03:00" })),
    );
  });

  test("a place: an empty name is none, a country said once, a point only of real numbers", () => {
    expect(placeOf(picture("a.jpg", { location: "", town: "Ushuaia", country: "Argentina" }))).toBe(
      "Ushuaia, Argentina",
    );
    expect(placeOf(picture("b.jpg", { state: "Singapore", country: "Singapore" }))).toBe(
      "Singapore",
    );
    expect(placeOf(picture("c.jpg", { lat: "", lon: "" }))).toBe("");
    expect(placeOf(picture("d.jpg", { lat: "-54.8", lon: "-68.3" }))).toBe("54.80°S 68.30°W");
    expect(placeOf(picture("e.jpg", { lat: -54.8, lon: -68.3 }))).toBe("54.80°S 68.30°W");
    expect(placeOf(picture("f.jpg", { lat: "south", lon: 3 }))).toBe("");
  });

  test("a kept bar is taken only in the parts this panel knows", () => {
    expect(
      barOf({ view: "time", group: "camera", sort: "name", shown: { search: "ice" } }),
    ).toEqual({ view: "time", group: "camera", sort: "name", shown: { search: "ice" } });
    expect(barOf({ view: "map", group: "mood", sort: 3, shown: { search: 7, fill: "x" } })).toEqual(
      { view: "list", group: "day", sort: "time", shown: {} },
    );
    expect(barOf("list")).toBeUndefined();
  });
});

/** A picture on the site, shown with `facts`, whose files say `own`. */
const onSite = (facts: Record<string, unknown>, own: Record<string, unknown>): Picture =>
  picture("a.jpg", facts, {
    where: "both",
    standing: { state: "on", ticked: true },
    stack: { files: [{ file: "/f/a.jpg", name: "a.jpg" }], standings: [], sources: [], facts: own },
  });

describe(
  "a picture on the site whose waiting edit emptied what the site needs",
  { tags: ["sanity"] },
  () => {
    test("is blocked, and says what it needs", () => {
      const { alt: _gone, ...rest } = FULL;
      const state = stateOf(onSite(rest, FULL), JUDGE);
      expect(state.needs).toEqual(["words"]);
      expect(state.sync).toBe("blocked");
    });

    test("a place cleared blocks nothing: a picture goes up without one", () => {
      const { town: _gone, ...rest } = FULL;
      const state = stateOf(onSite(rest, FULL), JUDGE);
      expect(state.needs).toEqual([]);
      expect(state.sync).toBeUndefined();
    });

    test("one that never had them is left as it stands on the site", () => {
      const { alt: _gone, ...rest } = FULL;
      expect(stateOf(onSite(rest, rest), JUDGE).sync).toBeUndefined();
      expect(stateOf(onSite(FULL, FULL), JUDGE).sync).toBeUndefined();
    });
  },
);

describe("a ticked picture whose file is gone", { tags: ["sanity"] }, () => {
  test("can be unticked, though it has no file here", () => {
    const missing = {
      ...picture("a.jpg", FULL),
      stack: undefined,
      where: "cloud",
      standing: { state: "on", ticked: true, staged: true, missing: true },
    } as unknown as Picture;
    expect(stateOf(missing, JUDGE)).toMatchObject({ on: true, canTick: true, missing: true });
    // One the site alone has, with nothing missing, still can't.
    const site = { ...missing, standing: { state: "on", ticked: true } } as unknown as Picture;
    expect(stateOf(site, JUDGE).canTick).toBe(false);
  });
});
