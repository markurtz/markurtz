// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { albumFactsFor, factNotes, writeFacts } from "../../../src/catalog/album-gear.ts";
import { content, siteCopy } from "../../helpers/site.ts";

const ANT = "studio/albums/antarctica";

beforeEach(() => {
  vi.stubEnv("MEDIA_SITE", siteCopy());
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("an album's camera and lenses facts", { tags: ["sanity"] }, () => {
  test("follow its files, most used first", () => {
    const facts = albumFactsFor(ANT, [
      { camera: "EOS R6 Mark II", lens: "RF15-35mm" },
      { camera: "EOS R6 Mark II", lens: "RF15-35mm" },
      { camera: "Pixel" },
    ]);
    expect(facts?.changed).toEqual({ camera: "EOS R6 Mark II and Pixel", lenses: "RF15-35mm" });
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

  test("keep the names they give while a file names no gear at all", () => {
    // Antarctica's facts say an EOS R8 and the RF24-240mm; one of its files was never read.
    const facts = albumFactsFor(ANT, [{ camera: "EOS R6 Mark II", lens: "RF15-35mm" }, {}]);
    expect(facts?.changed).toEqual({
      camera: "EOS R6 Mark II and EOS R8",
      lenses: "RF15-35mm and RF24-240mm F4-6.3 IS USM",
    });
    expect(
      content(process.env["MEDIA_SITE"] as string, "studio/albums/antarctica/page.yaml"),
    ).toContain("camera: Canon EOS R8");
  });

  test("a file that names a lens but no camera keeps the camera names; names split as the site splits them", () => {
    const facts = albumFactsFor(ANT, [
      { camera: "EOS R6 Mark II", lens: "RF15-35mm" },
      { lens: "RF15-35mm" },
    ]);
    expect(facts?.changed).toEqual({ camera: "EOS R6 Mark II and EOS R8", lenses: "RF15-35mm" });
    writeFacts({
      file: (facts as { file: string }).file,
      changed: { camera: "Phone,Canon EOS R8" },
    });
    expect(albumFactsFor(ANT, [{ camera: "EOS R8" }, {}])?.changed).toMatchObject({
      camera: "EOS R8 and Phone",
    });
  });

  test("names only removed files gave leave; a lens fact only they named is taken away", () => {
    // Antarctica says the RF24-240mm; its only picture with that lens goes, a phone's stays.
    const facts = albumFactsFor(
      ANT,
      [{ camera: "Pixel" }],
      [{ camera: "Canon EOS R8", lens: "RF24-240mm F4-6.3 IS USM" }],
    );
    expect(facts?.changed).toEqual({ camera: "Pixel", lenses: null });
    expect(factNotes(facts)).toContain("album's lenses: taken away");
    writeFacts(facts);
    expect(
      content(process.env["MEDIA_SITE"] as string, "studio/albums/antarctica/page.yaml"),
    ).not.toContain("lenses:");
    // A lens the fact names that no file taken out had stays.
    writeFacts({
      file: (facts as { file: string }).file,
      changed: { lenses: "RF50mm and RF15-35mm" },
    });
    expect(
      albumFactsFor(ANT, [{ camera: "Pixel" }], [{ camera: "EOS R8", lens: "RF15-35mm" }]),
    ).toBeUndefined();
  });

  test("an album with no file of its own, or no gear named, changes nothing", () => {
    expect(albumFactsFor("studio/albums/nowhere", [{ camera: "EOS R8" }])).toBeUndefined();
    expect(albumFactsFor(ANT, [{}])).toBeUndefined();
  });
});
