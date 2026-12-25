// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A new draft's facts still to fill in: found, and taken away once written or kept.
import { parseDocument } from "yaml";
import { describe, expect, test } from "vitest";
import {
  clearGuess,
  confirmMark,
  markGuess,
  toFillIn,
  wordsOfKey,
} from "../../../src/site/fill.ts";
import { editDocument } from "../../../src/site/document.ts";
import { albumFrom } from "../../../src/site/life.ts";

const DRAFT = `title: Ice
summary: "[confirm the summary]"
tags:
  - photo
  # [confirm the tags]
facts:
  region: Polar # [confirm the region]
  place: Ice # a note of my own
  camera:
    - "[confirm the camera]"
`;

describe("to fill", { tags: ["sanity"] }, () => {
  test("finds each fact to fill in and each guess, in the file's order", () => {
    expect(toFillIn(parseDocument(DRAFT))).toEqual([
      { path: ["summary"] },
      { path: ["tags"], guess: ["photo"] },
      { path: ["facts", "region"], guess: "Polar" },
      { path: ["facts", "camera"] },
    ]);
    expect(toFillIn(parseDocument("- a list"))).toEqual([]);
    expect(wordsOfKey("startedAt")).toBe("started at");
    expect(confirmMark("place")).toBe("[confirm the place]");
  });

  test("a guess marked on a list is found, and kept by writing it", () => {
    const doc = parseDocument("title: A\ntags: [photo]\n");
    markGuess(doc, ["tags"], "tags");
    expect(toFillIn(doc)).toEqual([{ path: ["tags"], guess: ["photo"] }]);
    clearGuess(doc, ["tags", 0]);
    expect(toFillIn(doc)).toEqual([]);
    // A path with nothing there changes nothing.
    markGuess(doc, ["nothing"], "nothing");
    clearGuess(doc, ["facts", "nothing"]);
    expect(doc.toString()).toBe("title: A\ntags: [ photo ]\n");
  });

  test("writing a fact takes its guess's mark away, and keeps a comment of Mark's own", () => {
    const doc = parseDocument(DRAFT);
    const keys = new Set(["title", "summary", "tags", "facts"]);
    editDocument(doc, [{ path: ["facts", "region"], value: "Americas" }], keys, "a page");
    editDocument(doc, [{ path: ["facts", "place"], value: "Ushuaia" }], keys, "a page");
    expect(String(doc)).toContain("region: Americas\n");
    expect(String(doc)).toContain("place: Ushuaia # a note of my own\n");
    expect(toFillIn(doc).map((t) => t.path.join("."))).toEqual(["summary", "tags", "facts.camera"]);
    // A comment holding a mark and words of its own keeps the words.
    const both = parseDocument("title: A\nfacts:\n  kind: x # mine [confirm the kind]\n");
    clearGuess(both, ["facts", "kind"]);
    expect(String(both)).toBe("title: A\nfacts:\n  kind: x # mine\n");
  });

  test("an album's folder gives its dates, kinds and place; what it can't tell is left out", () => {
    const from = albumFrom({
      title: "Patagonia",
      files: 3,
      first: "2025-01-04 10:00:00",
      last: "2025-01-06 18:00:00",
      towns: [{ town: "Ushuaia", country: "Argentina", code: "AR" }],
      cameras: ["Canon EOS R8"],
      lenses: [],
      videos: 1,
      tags: [],
    });
    expect(from).toMatchObject({
      title: "Patagonia",
      facts: {
        date: "2025-01-04",
        until: "2025-01-06",
        tags: ["photo", "video"],
        region: "Americas",
        place: "Ushuaia, Argentina",
        camera: "Canon EOS R8",
      },
    });
    expect(from.facts).not.toHaveProperty("summary");
    expect(from.facts).not.toHaveProperty("editor");
    // A folder with no capture times tells no dates.
    const bare = albumFrom({
      title: "X",
      files: 0,
      towns: [],
      cameras: [],
      lenses: [],
      videos: 0,
      tags: [],
    });
    expect(bare.facts).not.toHaveProperty("date");
    expect(bare.facts).not.toHaveProperty("camera");
  });
});
