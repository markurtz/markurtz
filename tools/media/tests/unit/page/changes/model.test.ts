// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What collected changes mean for pictures: values shown and where they came from, changes made
// from edits, what a write has done, conflicts, and the file edits of the one review.
import { describe, expect, test } from "vitest";
import type { Change, Picture } from "../../../../src/page/api.ts";
import {
  applied,
  checkValue,
  conflictsOf,
  done,
  factName,
  factsOf,
  isReady,
  isTagFact,
  namedOf,
  problemOf,
  prune,
  reviewPlan,
  same,
  sameRef,
  setChange,
  shownValue,
  splitTag,
  tagChange,
  tagOf,
  tagsIn,
  textOf,
  valueOf,
} from "../../../../src/page/changes/model.ts";
import { cloudPicture, picture, stack } from "../../../helpers/page.ts";

const A = picture(stack("a.jpg", "2024-12-28 09:00:00", { alt: "A penguin" }));
const B = picture(stack("b.jpg", "2024-12-28 10:00:00"), "both", "changed");
const C = cloudPicture(9);
/** A picture with tags in every group, a rating and a place. */
const { cloud: _cloud, ...LOCAL_A } = A;
const T: Picture = {
  ...LOCAL_A,
  where: "local",
  id: "/pics/trip/t.jpg",
  facts: { ...A.facts, who: ["Family|Ana"], scene: ["Shore"], rating: 4, lat: -64.5 },
  stack: {
    ...(A.stack as NonNullable<Picture["stack"]>),
    id: "/pics/trip/t.jpg",
    files: [{ file: "/pics/trip/t.jpg", kind: "image", name: "t.jpg" }],
  },
};

describe("values", { tags: ["smoke"] }, () => {
  test("read as text or tags, and compare loosely", () => {
    expect(valueOf(T.facts, "rating")).toBe("4");
    expect(valueOf(T.facts, "who")).toEqual(["Family|Ana"]);
    expect(valueOf({ ...T.facts, keywords: undefined as never }, "keywords")).toEqual([]);
    expect(valueOf(T.facts, "town")).toBeUndefined();
    expect(valueOf({ ...T.facts, town: "" }, "town")).toBeUndefined();
    expect(textOf(["a", "b"])).toBe("a; b");
    expect(textOf(undefined)).toBe("");
    expect(textOf("x")).toBe("x");
    expect(tagsIn(" a; b ;; a")).toEqual(["a", "b"]);
    expect(same(["b", "a"], ["a", "b"])).toBe(true);
    expect(same(["a"], undefined)).toBe(false);
    expect(same(undefined, [])).toBe(true);
    expect(same(["a"], ["b"])).toBe(false);
    expect(same(undefined, "")).toBe(true);
    expect(isTagFact("who")).toBe(true);
    expect(isTagFact("alt")).toBe(false);
    expect(splitTag("who|Family|Ana")).toEqual(["who", "Family|Ana"]);
    expect(splitTag("blue")).toEqual(["keywords", "blue"]);
    expect(splitTag("|x")).toEqual(["keywords", "|x"]);
    expect(tagOf("keywords", "blue")).toBe("blue");
    expect(tagOf("what", "Ice")).toBe("what|Ice");
    expect(factName("alt")).toBe("Alt text");
    expect(factName("town")).toBe("Town");
    expect(namedOf([A])).toBe("a.jpg");
    expect(namedOf([A, B])).toBe("2 pictures");
  });
});

describe("changes made from edits", { tags: ["smoke"] }, () => {
  test("set a value on the pictures that lack it, the same pictures replacing", () => {
    expect(setChange([A], "alt", "A penguin")).toBeUndefined();
    const c = setChange([A, B], "alt", "A seal") as Change;
    expect(c.title).toBe("Alt text: A seal for 2 pictures");
    expect(c.targets.map((t) => t.was)).toEqual([{ alt: "A penguin" }, { alt: undefined }]);
    expect(c.source).toBe("edit");
    expect(setChange([A, B], "alt", "A whale")?.id).toBe(c.id);
    const cleared = setChange([A], "alt", undefined, { source: "suggestion", reason: "why" });
    expect(cleared).toMatchObject({
      title: "Alt text: clear for a.jpg",
      set: { alt: "" },
      reason: "why",
    });
    expect(setChange([T], "who", ["Family|Ana"])).toBeUndefined();
    expect(setChange([T], "who", undefined)?.set).toEqual({ who: [] });
    // A picture already showing the value with the changes collected is left out.
    expect(setChange([A, B], "alt", "A seal", { changes: [c] })).toBeUndefined();
  });

  test("add a tag where it is missing, or take it off with the tags under it", () => {
    expect(tagChange([T], "who|Family|Ana", "add")).toBeUndefined();
    const add = tagChange([A, T], "who|Bo", "add") as Change;
    expect(add.title).toBe("Who: add Bo for 2 pictures");
    const off = tagChange([A, T], "who|Family", "remove") as Change;
    expect(off).toMatchObject({ title: "Who: take off Family for t.jpg", remove: ["who|Family"] });
    expect(tagChange([A], "who|Family", "remove")).toBeUndefined();
    // Taking off a tag a change adds names the same change, so it replaces it.
    expect(tagChange([A, T], "who|Bo", "remove", [add])?.id).toBe(add.id);
  });
});

describe("values with changes", { tags: ["smoke"] }, () => {
  test("show each change in order, with where each came from", () => {
    const set = setChange([A], "alt", "A seal") as Change;
    const suggestion = setChange([A], "town", "Ushuaia", {
      source: "suggestion",
      reason: "Timeline",
    }) as Change;
    const tags = tagChange([T], "scene|Ice", "add") as Change;
    const off = tagChange([T], "who|Family", "remove") as Change;
    const seen = applied(A, [set, suggestion, tags]);
    expect(seen.values).toEqual({ alt: "A seal", town: "Ushuaia" });
    expect(seen.origins["town"]).toMatchObject({ source: "suggested", reason: "Timeline" });
    expect(seen.origins["alt"]?.source).toBe("changed");
    const t = applied(T, [tags, off, tags]);
    expect(t.values).toEqual({ scene: ["Shore", "Ice"], who: [] });
    expect(shownValue(T, "who", [off])).toEqual([
      [],
      expect.objectContaining({ source: "changed" }),
    ]);
    expect(shownValue(A, "alt", [])).toEqual(["A penguin", { source: "file" }]);
    expect(applied(T, [setChange([T], "who", ["X"]) as Change]).values["who"]).toEqual(["X"]);
    const none = { ...(setChange([T], "who", ["X"]) as Change), set: { who: undefined } };
    expect(applied(T, [none]).values["who"]).toEqual([]);
  });

  test("show the marks a write left: Suggested always, Saved while the next Sync changes it", () => {
    const kept = [
      { ref: { files: ["/pics/trip/a.jpg"] }, fact: "town", source: "suggested" as const },
      { ref: { files: ["/pics/trip/a.jpg"] }, fact: "alt", source: "saved" as const },
      { ref: { files: ["/pics/trip/b.jpg"] }, fact: "alt", source: "saved" as const, reason: "r" },
    ];
    expect(applied(A, [], kept).origins).toEqual({ town: { source: "suggested" } });
    expect(applied(B, [], kept).origins).toEqual({ alt: { source: "saved", reason: "r" } });
  });
});

describe("what the review writes", { tags: ["smoke"] }, () => {
  test("waits for a suggestion to be accepted", () => {
    const s = setChange([A], "town", "Ushuaia", { source: "suggestion" }) as Change;
    expect(isReady(s, {})).toBe(false);
    expect(isReady(s, { [s.id]: "accepted" })).toBe(true);
    expect(factsOf(tagChange([A], "who|Bo", "add") as Change)).toEqual(["who"]);
  });

  test("is one edit a picture, the changes made in order; cloud pictures left to the cloud", () => {
    const changes = [
      setChange([A, B, C], "alt", "A seal") as Change,
      setChange([A], "title", "") as Change,
      setChange([A], "title", "Back") as Change,
      setChange([B], "caption", "x") as Change,
      { ...(setChange([B], "caption", "x") as Change), id: "clear", set: { caption: "" } },
      tagChange([A, T], "who|Bo", "add") as Change,
      tagChange([T], "who|Family", "remove") as Change,
      setChange([T], "who", ["Cy", "Di"]) as Change,
      setChange([A], "town", "X", { source: "suggestion" }) as Change,
    ];
    const plan = reviewPlan({ changes, verdicts: {} }, [A, B, C, cloudPicture(5), T]);
    expect(plan.cloud).toEqual([C]);
    expect(plan.changes).toHaveLength(8);
    expect(plan.edits).toEqual([
      { files: ["/pics/trip/a.jpg"], set: { alt: "A seal", title: "Back", who: "Bo" } },
      { files: ["/pics/trip/b.jpg"], set: { alt: "A seal" }, clear: ["caption"] },
      { files: ["/pics/trip/t.jpg"], set: { who: "Cy; Di" } },
    ]);
    expect(plan.bad).toEqual([]);
  });

  test("sends each tag group whole, as the changes leave it in the order made", () => {
    const ana: Picture = { ...T, facts: { ...T.facts, who: ["Ana"] } };
    const addThenNone = reviewPlan(
      {
        changes: [
          tagChange([A], "who|Ana", "add") as Change,
          { ...(setChange([A], "who", ["X"]) as Change), set: { who: [] } },
        ],
        verdicts: {},
      },
      [A],
    );
    expect(addThenNone.edits).toEqual([{ files: ["/pics/trip/a.jpg"], clear: ["who"] }]);
    const offThenSet = reviewPlan(
      {
        changes: [
          tagChange([ana], "who|Ana", "remove") as Change,
          setChange([ana], "who", ["Ana", "Bob"]) as Change,
        ],
        verdicts: {},
      },
      [ana],
    );
    expect(offThenSet.edits).toEqual([{ files: ["/pics/trip/t.jpg"], set: { who: "Ana; Bob" } }]);
  });

  test("leaves out a change with a value the files can't take, and says why", () => {
    const late = { ...(setChange([A], "taken", "x") as Change), set: { taken: "soon" } };
    const plan = reviewPlan(
      { changes: [late, setChange([A], "alt", "Ok") as Change], verdicts: {} },
      [A],
    );
    expect(plan.bad).toEqual([
      { change: late, problem: 'Taken "soon" is not a time such as 2024-12-24 10:00:00' },
    ]);
    expect(plan.edits).toEqual([{ files: ["/pics/trip/a.jpg"], set: { alt: "Ok" } }]);
  });

  test("checks each kind of value as the files' writer would", () => {
    expect(checkValue("taken", "2024-12-24 10:00:00")).toBeUndefined();
    expect(checkValue("taken", "")).toBeUndefined();
    expect(checkValue("who", "anything; at all")).toBeUndefined();
    expect(checkValue("zone", "-03:00")).toBeUndefined();
    expect(checkValue("zone", "3h")).toBe('Zone "3h" is not a zone such as -03:00');
    expect(checkValue("rating", "6")).toBe('Rating "6" is not 0 to 5 stars');
    expect(checkValue("rating", "5")).toBeUndefined();
    expect(checkValue("lat", "91")).toBe('Latitude "91" is not a number from -90 to 90');
    expect(checkValue("lon", "x")).toBe('Longitude "x" is not a number from -180 to 180');
    expect(checkValue("lon", "-170.5")).toBeUndefined();
    expect(checkValue("release", "Limited")).toBeUndefined();
    expect(checkValue("release", "maybe")).toMatch(/^Release "maybe" is not one of unlimited/);
    expect(checkValue("title", "x")).toBeUndefined();
    expect(problemOf(tagChange([A], "who|Bo", "add") as Change)).toBeUndefined();
  });
});

describe("after a write", { tags: ["smoke"] }, () => {
  test("pictures that have what a change asks leave it, with a mark kept", () => {
    const edit = setChange([A, B], "alt", "A seal") as Change;
    const waiting = setChange([A, B], "town", "X", { source: "suggestion" }) as Change;
    const accepted = setChange([A], "title", "T", { source: "suggestion", reason: "R" }) as Change;
    const checked = setChange([A], "caption", "C", { source: "suggestion" }) as Change;
    const elsewhere = setChange([C], "alt", "Far") as Change;
    const written: Picture = {
      ...A,
      facts: { ...A.facts, alt: "A seal", town: "X", title: "T", caption: "C" },
    };
    const kept = [
      { ref: { files: ["/pics/trip/a.jpg"] }, fact: "alt", source: "saved" as const },
      { ref: { files: ["/gone.jpg"] }, fact: "alt", source: "saved" as const, reason: "old" },
      { ref: { files: ["/gone.jpg"] }, fact: "alt", source: "saved" as const },
      { ref: { files: ["/pics/trip/b.jpg"] }, fact: "zone", source: "saved" as const },
    ];
    const B2: Picture = { ...B, mark: undefined as never };
    const { mark: _m, ...unmarked } = B2;
    const left = prune(
      {
        changes: [edit, waiting, accepted, checked, elsewhere],
        // A verdict for a change no longer collected goes with it.
        verdicts: { [accepted.id]: "accepted", [checked.id]: "checked", gone: "accepted" },
        kept,
      },
      [written, unmarked as Picture],
    );
    expect(left.changes.map((c) => [c.id, c.targets.length])).toEqual([
      [edit.id, 1],
      [waiting.id, 1],
      [elsewhere.id, 1],
    ]);
    expect(left.changes[2]).toBe(elsewhere);
    expect(left.verdicts).toEqual({});
    expect(left.kept).toEqual([
      { ref: { files: ["/gone.jpg"] }, fact: "alt", source: "saved" },
      expect.objectContaining({ fact: "alt", source: "saved" }),
      { ref: expect.anything(), fact: "title", source: "suggested", reason: "R" },
    ]);
    expect(done(edit, written)).toBe(true);
    expect(done(edit, B)).toBe(false);
  });

  test("knows a write did a change even where the files keep the value their own way", () => {
    const facts = {
      taken: "2024-12-28 09:00:00",
      zone: "+00:00",
      countryCode: "US",
      release: "unlimited" as const,
      lat: -54.801234,
    };
    const written: Picture = { ...A, facts: { ...A.facts, ...facts } };
    const asTyped = {
      taken: "2024-12-28T09:00:00",
      zone: "Z",
      countryCode: "us",
      release: "Unlimited",
      lat: "-54.8012341",
    };
    for (const [fact, v] of Object.entries(asTyped))
      expect([fact, done(setChange([A], fact, v) as Change, written)]).toEqual([fact, true]);
    expect(done(setChange([A], "lat", "-54.9") as Change, written)).toBe(false);
    expect(done(setChange([A], "zone", "+01:00") as Change, written)).toBe(false);
  });

  test("names values the files changed since a change was made", () => {
    const edit = setChange([A, B], "alt", "A seal") as Change;
    const elsewhere = setChange([C], "alt", "Far") as Change;
    const now: Picture = { ...A, facts: { ...A.facts, alt: "A walrus" } };
    expect(conflictsOf([edit, elsewhere], [now, B])).toEqual([
      { change: edit, picture: now, fact: "alt", was: "A penguin", now: "A walrus" },
    ]);
  });

  test("knows a picture by a file, its cloud copy or its fingerprint", () => {
    expect(sameRef({ files: ["/a"] }, { files: ["/a", "/b"] })).toBe(true);
    expect(
      sameRef(
        { files: [], cloud: { album: "x", entry: "1" } },
        { files: [], cloud: { album: "x", entry: "1" } },
      ),
    ).toBe(true);
    expect(sameRef({ files: [], cloud: { album: "x", entry: "1" } }, { files: [] })).toBe(false);
    expect(sameRef({ files: [], fingerprint: "f" }, { files: [], fingerprint: "f" })).toBe(true);
    expect(sameRef({ files: [] }, { files: [] })).toBe(false);
  });
});
