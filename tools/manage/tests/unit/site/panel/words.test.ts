// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// How a row reads in the page's list.
import { describe, expect, test } from "vitest";
import {
  CHANGED_WORDS,
  KIND_WORDS,
  PICTURE_WORDS,
  TIME_WORDS,
  rowWords,
  WORDS,
} from "../../../../src/site/panel/words.ts";

describe("a row's words", { tags: ["smoke"] }, () => {
  test("its kind, then what it says or how many", () => {
    expect(rowWords({ id: "details", kind: "details", text: "About" })).toEqual({
      name: "Details",
      detail: "About",
    });
    expect(rowWords({ id: "pictures", kind: "pictures", text: "", count: 1 })).toEqual({
      name: "Pictures",
      detail: "1",
    });
    expect(rowWords({ id: "body.0", kind: "media", text: "", count: 3 })).toEqual({
      name: "Pictures",
      detail: "3",
    });
    expect(rowWords({ id: "body.1", kind: "cook", text: "guide" })).toEqual({
      name: "Guide",
      detail: "",
    });
    expect(rowWords({ id: "body.2", kind: "cook", text: "recipe" })).toEqual({
      name: "Recipe",
      detail: "",
    });
    expect(rowWords({ id: "body.3", kind: "cards", text: "software" })).toEqual({
      name: "Cards",
      detail: "software",
    });
  });

  test("every kind of row has a name, and the panel is called Site manager", () => {
    expect(Object.values(KIND_WORDS).every(Boolean)).toBe(true);
    expect(WORDS.name).toBe("Site manager");
  });
});

describe("a gallery's Send", { tags: ["smoke"] }, () => {
  test("says what goes up, or that nothing does", () => {
    expect(PICTURE_WORDS.sendSays({ add: 0, change: 0, off: 0 })).toBe("Nothing new to send.");
    expect(PICTURE_WORDS.sendSays({ add: 2, change: 1, off: 3 })).toBe(
      "2 to add, 1 to change, 3 to take off.",
    );
  });

  test("says when none, or only some, of its photos are ticked to go", () => {
    expect(PICTURE_WORDS.sendTicked({ ticked: 0, of: 1 })).toBe(
      "Its photo isn't ticked. Tick it in Choose to send it.",
    );
    expect(PICTURE_WORDS.sendTicked({ ticked: 0, of: 6 })).toBe(
      "None of its 6 photos is ticked. Tick the ones to send in Choose.",
    );
    expect(PICTURE_WORDS.sendTicked({ ticked: 2, of: 6 })).toBe(
      "2 of its 6 photos are ticked to go.",
    );
  });
});

describe("Changes, in words", { tags: ["smoke"] }, () => {
  test("each part of a picture changed, and a list in the settings that gained or lost values", () => {
    const W = CHANGED_WORDS;
    expect(Object.values(W.aspect).map((say) => say(2))).toEqual([
      "Words on 2 pictures",
      "Place set on 2 pictures",
      "Time changed on 2 pictures",
      "Tags on 2 pictures",
      "Camera or lens on 2 pictures",
      "Credit on 2 pictures",
      "Draft changed on 2 pictures",
      "New web copies of 2 pictures",
    ]);
    expect(W.pictures.removed(1)).toBe("1 picture taken off the page");
    expect([W.drafted(2), W.undrafted(1)]).toEqual([
      "2 pictures kept as drafts",
      "1 picture out of drafts",
    ]);
    expect(W.listValues(["labels", "album", "kind"], ["trip"], ["walk"])).toBe(
      "trip, walk (taken out)",
    );
    const tags = ["labels", "media", "what"];
    const kinds = ["labels", "album", "kind"];
    expect([
      W.list(tags, 1, 0),
      W.list(tags, 3, 0),
      W.list(kinds, 0, 1),
      W.list(kinds, 0, 2),
      W.list(tags, 1, 1),
      W.list(kinds, 1, 1),
    ]).toEqual([
      "New tag in the site list",
      "3 new tags in the site list",
      expect.stringMatching(/^A label taken out of /),
      expect.stringMatching(/^2 labels taken out of /),
      "Tags changed in the site list",
      expect.stringMatching(/^Labels changed in /),
    ]);
  });
});

describe("a camera's clock read by its GPS", { tags: ["smoke"] }, () => {
  test("says how many pictures meet the track once moved", () => {
    expect(TIME_WORDS.clockWhyTrack(1)).toBe(
      "Its GPS meets your track at 1 picture only once moved",
    );
    expect(TIME_WORDS.clockWhyTrack(4)).toBe(
      "Its GPS meets your track at 4 pictures only once moved",
    );
  });

  test("says how far off it looks, and only that it is off when under a minute", () => {
    expect(TIME_WORDS.clockOff(3_900_000)).toBe("Clock looks 1 h 5 min behind");
    expect(TIME_WORDS.clockOff(-120_000, "UTC−3")).toBe("Clock looks 2 min ahead · UTC−3");
    expect(TIME_WORDS.clockOff(0, "UTC−3")).toBe("Clock looks off · UTC−3");
    expect(TIME_WORDS.clockOff(20_000)).toBe("Clock looks off");
  });
});
