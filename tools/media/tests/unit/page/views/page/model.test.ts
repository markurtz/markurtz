// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Page view's model: which pictures the page shows and by which ids, the filter's choices and
// counts, the rule a filter makes, and the words for rules, days, spans, blocks and places.
import { describe, expect, test } from "vitest";
import type { Block } from "@markurtz/page-format/schema";
import type { Picture } from "../../../../../src/page/api.ts";
import {
  anyOn,
  atWords,
  blockWords,
  choicesOf,
  dayWords,
  looseBlocks,
  onSite,
  pageItems,
  placeWords,
  refWords,
  ruleOfFilters,
  ruleWords,
  spanWords,
  valueWords,
} from "../../../../../src/page/views/page/model.ts";
import { ANT, cloudPicture, picture, stack } from "../../../../helpers/page.ts";

/** A picture on the site, by its number, with facts of its own. */
const onSiteAs = (n: number, taken: string, facts: Partial<Picture["facts"]> = {}): Picture => {
  const p = cloudPicture(n, taken);
  return { ...p, facts: { ...p.facts, ...facts } };
};

/** A picture with no title of its own. */
const untitled = (p: Picture): Picture => {
  const { title: _title, ...facts } = p.facts;
  return { ...p, facts };
};

const film: Picture = {
  ...untitled(onSiteAs(3, "2024-12-25 10:00:00")),
  cloud: { ref: { album: ANT, entry: "3" }, name: "IMG_3.mp4", kind: "video" },
  width: 1080,
  height: 1920,
};

/** A client gallery's photo, by its id, with its Scene. */
const photo = (n: number, taken: string, scene?: string[]): Picture => {
  const p = onSiteAs(n, taken, { scene: scene ?? [] });
  const cloud = p.cloud as NonNullable<Picture["cloud"]>;
  return { ...p, cloud: { ...cloud, ref: { album: ANT, entry: `ph-${n}` } } };
};

/** A picture's name, as a view would give it. */
const name = (r: unknown) => `#${String(r)}`;

/** A note block, by its id, where it sits. */
const block = (id: string, at?: Block["at"]): Block => ({
  id,
  type: "note",
  text: id,
  ...(at && { at }),
});

describe("the pictures a page shows", { tags: ["smoke"] }, () => {
  test("those on the site by number, new ones below zero; drafts, leaving and the rest left out", () => {
    const fresh = picture(stack("n.jpg", "2024-12-26T09:00:00"), "local", "new");
    const waiting = picture(stack("w.jpg", "2024-12-26T10:00:00"), "local");
    const pdf = picture(stack("p.pdf", undefined), "local", "new");
    const doc = {
      ...pdf,
      stack: {
        ...(pdf.stack as NonNullable<Picture["stack"]>),
        files: [
          {
            ...(pdf.stack?.files[0] as NonNullable<Picture["stack"]>["files"][number]),
            kind: "pdf",
          },
        ],
      },
    } as Picture;
    const draft: Picture = {
      ...onSiteAs(5, "2024-12-27 10:00:00"),
      cloud: { ...(onSiteAs(5, "x").cloud as NonNullable<Picture["cloud"]>), draft: true },
    };
    const leaving = { ...onSiteAs(7, "2024-12-27 11:00:00"), mark: "leaving" as const };
    const gone = { ...picture(stack("g.jpg", undefined), "local"), mark: "leaving" as const };
    const page = pageItems(
      [onSiteAs(1, "2024-12-24 09:00:00"), film, fresh, waiting, doc, draft, leaving, gone],
      false,
    );
    expect(page.items.map((i) => [i.id, i.kind])).toEqual([
      [1, "photo"],
      [3, "film"],
      [-1, "photo"],
    ]);
    expect(page.items[1]).toMatchObject({ name: "IMG_3.mp4", portrait: true });
    expect(page.items[0]).toMatchObject({ taken: "2024-12-24T09:00:00", name: "Cloud 1" });
    expect([...page.leaving]).toEqual([7]);
    expect(page.pictures.get(-1)).toBe(fresh);
    expect(onSite(1)).toBe(true);
    expect(onSite(-1)).toBe(false);
    expect(onSite("p1")).toBe(true);
  });

  test("a client gallery's photos keep their ids", () => {
    const p = onSiteAs(2, "2024-12-24 09:00:00");
    const page = pageItems(
      [
        {
          ...p,
          cloud: {
            ...(p.cloud as NonNullable<Picture["cloud"]>),
            ref: { album: ANT, entry: "ph-2" },
          },
        },
      ],
      true,
    );
    expect(page.items.map((i) => i.id)).toEqual(["ph-2"]);
  });

  test("a client gallery's photos fall in parts of the day by their first Scene, oldest first", () => {
    const page = pageItems(
      [
        photo(3, "2024-12-24 12:00:00", ["Ceremony"]),
        photo(1, "2024-12-24 08:00:00"),
        photo(2, "2024-12-24 09:00:00", ["Getting ready|Hair"]),
        photo(4, "2024-12-24 13:00:00"),
        photo(5, "2024-12-24 18:00:00", ["Getting ready"]),
      ],
      true,
    );
    expect(page.parts).toEqual(["Getting ready", "Ceremony"]);
    expect(page.items.map((i) => [i.id, i.part])).toEqual([
      ["ph-1", undefined],
      ["ph-2", "Getting ready"],
      ["ph-3", "Ceremony"],
      ["ph-4", "Ceremony"],
      ["ph-5", "Getting ready"],
    ]);
  });
});

describe("the filter and its rule", { tags: ["smoke"] }, () => {
  const page = pageItems(
    [
      onSiteAs(1, "2024-12-24 09:00:00", { what: ["Penguins|Gentoo"], town: "Paradise" }),
      onSiteAs(2, "2024-12-24 10:00:00", { what: ["Ice"], who: ["Mark"], town: "Paradise" }),
      film,
    ],
    false,
  );

  test("choices count what each would show, given the others; an empty choice that's on stays", () => {
    const choices = choicesOf(page.items, { what: ["Ice"], who: ["Ana"] }, "");
    expect(choices.what.map((c) => [c.value, c.count, c.on])).toEqual([["Ice", 0, true]]);
    const open = choicesOf(page.items, {}, "");
    expect(open.what.map((c) => [c.value, c.count])).toEqual([
      ["Ice", 2],
      ["Penguins", 1],
      ["Penguins|Gentoo", 1],
    ]);
    expect(open.kind.map((c) => c.value)).toEqual(["film", "photo"]);
    expect(open.who.map((c) => [c.value, c.on])).toEqual([["Mark", false]]);
    expect(valueWords("what", "Penguins|Gentoo")).toBe("Gentoo");
    expect(valueWords("kind", "film")).toBe("Films");
    expect(valueWords("kind", "photo")).toBe("Photos");
  });

  test("a filter makes a rule of its tags and places, and of one kind", () => {
    expect(anyOn({})).toBe(false);
    expect(anyOn({ what: ["Ice"] })).toBe(true);
    expect(ruleOfFilters({})).toBeUndefined();
    expect(ruleOfFilters({ kind: ["photo", "film"] })).toBeUndefined();
    expect(
      ruleOfFilters({
        who: ["Mark"],
        what: ["Ice"],
        scene: ["Kayaking"],
        place: ["Paradise"],
        kind: ["film"],
      }),
    ).toEqual({
      who: ["Mark"],
      what: ["Ice"],
      scene: ["Kayaking"],
      places: ["Paradise"],
      kind: "film",
    });
  });
});

describe("the view's words", { tags: ["smoke"] }, () => {
  test("rules part by part", () => {
    expect(ruleWords(undefined)).toBe("Holds what is written into it");
    const words = ruleWords({
      from: "2024-12-24",
      to: "2024-12-26T18:30",
      who: ["Mark"],
      what: ["Penguins|Gentoo"],
      scene: ["Kayaking"],
      places: ["Paradise"],
      camera: ["Canon EOS R8"],
      kind: "photo",
      items: [1, 2],
    });
    expect(words).toMatch(/^Dec 24 to Dec 26, 18:30 · Who: Mark · What: Gentoo/);
    expect(words).toContain("Camera: Canon EOS R8 · Photos · 2 pictures picked");
    expect(ruleWords({ from: "2024-12-24" })).toBe("From Dec 24");
    expect(ruleWords({ to: "2024-12-24" })).toBe("Up to Dec 24");
    expect(ruleWords({ kind: "film", items: [1] })).toBe("Films · 1 picture picked");
  });

  test("days, spans, places, blocks and where they sit", () => {
    expect(dayWords(2, undefined)).toEqual({ name: "Day 2", date: "" });
    expect(dayWords(1, { id: 1, kind: "photo", taken: "2024-12-24T09:00:00" }).date).toMatch(/Dec/);
    expect(spanWords(null)).toBe("");
    expect(spanWords({ first: { day: 2 }, last: { day: 2 } })).toBe("Day 2");
    expect(spanWords({ first: { day: 2 }, last: { part: "x" } })).toBe("Day 2");
    expect(spanWords({ first: { day: 2 }, last: { day: 4 } })).toBe("Days 2–4");
    expect(placeWords("page")).toBe("Every place of the page");
    expect(placeWords("nearby")).toBe("The places nearby");
    expect(placeWords([{ name: "Ushuaia" }, { name: "Paradise" }])).toBe("Ushuaia → Paradise");
    expect(placeWords({ section: "sea" })).toBe('The places of section "sea"');
    const long = "word ".repeat(20);
    expect(blockWords({ id: "a", type: "text", text: long })).toHaveLength(48);
    expect(blockWords({ id: "b", type: "media", items: [1, 2] })).toBe("2 pictures");
    expect(blockWords({ id: "c", type: "place", places: "page", look: "line" })).toBe(
      "Every place of the page",
    );
    expect(atWords({ before: 1 }, name)).toBe("before #1");
    expect(atWords({ after: 1 }, name)).toBe("after #1");
    expect(atWords({ start: "s" }, name)).toBe("at the start of section s");
    expect(atWords({ end: "s" }, name)).toBe("at the end of section s");
    expect(atWords({ time: "2024-12-24T09:00" }, name)).toBe("at 2024-12-24 09:00");
    const pictures = new Map([[1, onSiteAs(1, "2024-12-24 09:00:00")]]);
    expect(refWords(1, pictures)).toBe("file 1 (IMG_1.jpg)");
    expect(refWords(-1, pictures)).toBe("-1");
    expect(refWords("ph", pictures)).toBe("ph");
  });

  test("blocks by a picture the page doesn't show, and why", () => {
    const page = pageItems(
      [
        onSiteAs(1, "2024-12-24 09:00:00"),
        { ...onSiteAs(2, "2024-12-24 10:00:00"), mark: "leaving" as const },
      ],
      false,
    );
    const loose = looseBlocks(
      {
        flow: "time",
        sections: [],
        blocks: [
          block("ok", { after: 1 }),
          block("leaves", { before: 2 }),
          block("gone", { after: 9 }),
          block("photo", { after: "ph" }),
          block("timed", { time: "2024-12-24T09:00" }),
          block("free"),
        ],
      },
      page,
    );
    expect(loose.map((l) => [l.block.id, l.why])).toEqual([
      ["leaves", "It sits by file 2, which leaves at the next Sync."],
      ["gone", "It sits by file 9, which the page doesn't have."],
      ["photo", "It sits by its photo, which the page doesn't have."],
    ]);
  });
});
