// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { albumFactsFor, factNotes, writeFacts } from "../../../src/catalog/album-gear.ts";
import { editFacts } from "../../../src/catalog/items.ts";
import { content, siteCopy } from "../../helpers/site.ts";

const ANT = "studio/albums/antarctica";

beforeEach(() => {
  vi.stubEnv("MANAGE_SITE", siteCopy());
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Antarctica's page.yaml as it is now. */
const page = (): string =>
  content(process.env["MANAGE_SITE"] as string, "studio/albums/antarctica/page.yaml");

/** Antarctica's page.yaml, by the facts a camera it doesn't name gives. */
const albumFile = (): string =>
  (albumFactsFor(ANT, [{ camera: "Pixel" }]) as { file: string }).file;

/** Antarctica's page with no camera or lenses facts, as a new album starts. */
const emptied = (): void => {
  editFacts(albumFile(), { camera: null, lenses: null });
};

describe("an album's camera and lenses facts", { tags: ["sanity"] }, () => {
  test("an empty fact is filled from its files, most used first", () => {
    emptied();
    const facts = albumFactsFor(ANT, [
      { camera: "EOS R6 Mark II", lens: "RF15-35mm" },
      { camera: "EOS R6 Mark II", lens: "RF15-35mm" },
      { camera: "Pixel" },
    ]);
    expect(facts).toMatchObject({
      changed: { camera: "EOS R6 Mark II and Pixel", lenses: "RF15-35mm" },
      guesses: {},
    });
    expect(factNotes(facts)).toEqual([
      "album's camera: EOS R6 Mark II and Pixel",
      "album's lenses: RF15-35mm",
    ]);
    writeFacts(facts);
    expect(
      albumFactsFor(ANT, [{ camera: "EOS R6 Mark II", lens: "RF15-35mm" }, { camera: "Pixel" }]),
    ).toBeUndefined();
    writeFacts(undefined);
    expect(factNotes(undefined)).toEqual([]);
  });

  test("a fact with words in it is never replaced: the files' words are only a guess", () => {
    // Antarctica's facts say "Canon EOS R8" and the RF24-240mm, as typed.
    const was = page();
    const facts = albumFactsFor(ANT, [
      { camera: "EOS R8", lens: "RF24-240mm F4-6.3 IS USM" },
      { camera: "Apple iPhone 15 Pro", lens: "iPhone 15 Pro back camera" },
    ]);
    expect(facts).toMatchObject({
      changed: {},
      guesses: {
        camera: "EOS R8 and Apple iPhone 15 Pro",
        lenses: "RF24-240mm F4-6.3 IS USM and iPhone 15 Pro back camera",
      },
    });
    expect(factNotes(facts)).toEqual([]);
    writeFacts(facts);
    expect(page()).toBe(was);
  });

  test("a guess is what the files name, never joined to what was typed", () => {
    // Antarctica's facts say an EOS R8 and the RF24-240mm; one of its files was never read.
    expect(albumFactsFor(ANT, [{ camera: "EOS R6 Mark II", lens: "RF15-35mm" }, {}])).toEqual({
      file: expect.any(String),
      changed: {},
      guesses: { camera: "EOS R6 Mark II", lenses: "RF15-35mm" },
    });
    // Every file names the camera: a fact naming more is a guess the other way.
    expect(albumFactsFor(ANT, [{ camera: "EOS R8" }, { camera: "Pixel" }])?.guesses).toEqual({
      camera: "EOS R8 and Pixel",
    });
  });

  test("no guess while a file that names no gear may have been taken with what the fact names", () => {
    expect(albumFactsFor(ANT, [{ camera: "EOS R8" }, {}])).toBeUndefined();
    expect(
      albumFactsFor(ANT, [{ camera: "Canon EOS R8", lens: "RF24-240mm F4-6.3 IS USM" }]),
    ).toBeUndefined();
    // Names split as the site splits them.
    editFacts(albumFile(), { camera: "Phone,Canon EOS R8" });
    expect(albumFactsFor(ANT, [{ camera: "EOS R8" }, {}])).toBeUndefined();
    expect(albumFactsFor(ANT, [{ lens: "RF24-240mm F4-6.3 IS USM" }])).toBeUndefined();
  });

  test("an album with no file of its own, or no gear named, changes nothing", () => {
    expect(albumFactsFor("studio/albums/nowhere", [{ camera: "EOS R8" }])).toBeUndefined();
    expect(albumFactsFor(ANT, [{}])).toBeUndefined();
  });
});
