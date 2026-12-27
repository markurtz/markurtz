// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A picture's file in its item's record, from its facts.
import { describe, expect, test } from "vitest";
import { recordFileSchema, type RecordFile } from "@markurtz/media-contract/records";
import { noFacts, type Facts, type FileInfo } from "../../../src/meta/facts.ts";
import {
  cameraOf,
  entryFor,
  goesLive,
  gapsOf,
  licenseFor,
  madeOf,
  unreleasedIn,
  type Upload,
} from "../../../src/sync/record.ts";

const info = (extra: Partial<FileInfo> = {}): FileInfo => ({
  file: "/x/a.jpg",
  kind: "image",
  tree: [],
  present: new Set(),
  ...extra,
});

const pic = (facts: Partial<Facts> = {}, extra: Partial<Upload> = {}): Upload => ({
  kind: "image",
  file: "/x/a.jpg",
  name: "a.jpg",
  fingerprint: "f".repeat(64),
  passes: true,
  facts: { ...noFacts(), ...facts },
  info: info({ make: "Canon", model: "Canon EOS R8", lens: "RF24-105mm" }),
  exposure: { focal: 35.04, aperture: 7.98, seconds: 0.002, iso: 100 },
  ...extra,
});

const MADE = {
  version: "0123abcd",
  width: 1600,
  height: 1067,
  widths: [480, 960, 1600],
  preview: "data:image/webp;base64,UklGRg==",
};

/** A new picture's entry in an album. */
const entryOf = (p: Upload, before?: RecordFile): RecordFile => entryFor(p, 1, MADE, before, "add");

/** A new picture's exposure in the record, from its settings. */
const exposed = (exposure: Upload["exposure"]) => entryOf(pic({}, { exposure })).exposure;

/** Who took a picture, who to credit and its copyright notice, in the record. */
const rightsOf = (facts: Partial<Facts>, before?: RecordFile) => {
  const { creator, credit, copyright } = entryOf(pic(facts), before);
  return { creator, credit, copyright };
};

describe("a picture's facts in the record", { tags: ["sanity"] }, () => {
  test("its time, with its zone when it has one", () => {
    expect(entryOf(pic({ taken: "2024-12-28 09:25:01.25", zone: "-03:00" })).taken).toBe(
      "2024-12-28T09:25:01-03:00",
    );
    expect(entryOf(pic({ taken: "2024-12-28 09:25:01" })).taken).toBe("2024-12-28T09:25:01");
    expect(entryOf(pic())).not.toHaveProperty("taken");
  });

  test("its camera, its maker named once", () => {
    expect(cameraOf(info({ make: "Canon", model: "Canon EOS R8" }))).toBe("Canon EOS R8");
    expect(cameraOf(info({ make: "SONY", model: "ILCE-7M4" }))).toBe("SONY ILCE-7M4");
    expect(cameraOf(info({ model: "iPhone 15 Pro" }))).toBe("iPhone 15 Pro");
    expect(cameraOf(info({ make: "Apple" }))).toBe("Apple");
    expect(cameraOf(info())).toBeUndefined();
  });

  test("its exposure, as people write it", () => {
    expect([0.002, 1 / 3, 0.5, 2].map((seconds) => exposed({ seconds })?.shutter)).toEqual([
      "1/500",
      "1/3",
      "0.5s",
      "2s",
    ]);
    expect(exposed({ focal: 35.04, aperture: 7.98, seconds: 30, iso: 99.6 })).toEqual({
      focal: 35,
      aperture: 8,
      shutter: "30s",
      iso: 100,
    });
    expect(exposed({})).toBeUndefined();
    // One that rounds to nothing, or is no number, is left out: the record takes none at zero.
    expect(exposed({ focal: 0.04, aperture: 0.03, iso: 0.4 })).toBeUndefined();
    expect(
      exposed({
        focal: Number.POSITIVE_INFINITY,
        aperture: Number.NaN,
        seconds: Number.POSITIVE_INFINITY,
        iso: Number.NaN,
      }),
    ).toBeUndefined();
    expect(recordFileSchema.shape.exposure.parse(exposed({ focal: 0.04, iso: 200 }))).toEqual({
      iso: 200,
    });
    expect(recordFileSchema.shape.exposure.parse(exposed({ seconds: 0.25 }))).toEqual({
      shutter: "1/4",
    });
  });

  test("its place, at town level, with the town's center when known", () => {
    const facts = {
      town: "Ushuaia",
      state: "Tierra del Fuego",
      country: "Argentina",
      countryCode: "ar",
    };
    expect(entryOf(pic(facts, { pin: [-54.8, -68.3] })).place).toEqual({
      town: "Ushuaia",
      state: "Tierra del Fuego",
      country: "Argentina",
      code: "AR",
      pin: [-54.8, -68.3],
    });
    expect(entryOf(pic({ country: "Antarctica" }, { pin: [-64, -60] })).place).toEqual({
      country: "Antarctica",
    });
    expect(entryOf(pic()).place).toBeUndefined();
    // An older three-letter code is left out: the record takes two letters, and the name says it.
    expect(entryOf(pic({ country: "United States", countryCode: "USA" })).place).toEqual({
      country: "United States",
    });
    expect(entryOf(pic({ countryCode: " us " })).place).toEqual({ code: "US" });
    expect(entryOf(pic({ countryCode: "U1" })).place).toBeUndefined();
  });

  test("what it lacks", () => {
    // A place is never needed: a picture goes up with a named place, a region, or none.
    expect(gapsOf(pic())).toEqual(["time", "alt text"]);
    expect(gapsOf(pic({ taken: "2024-12-28 09:25:01", country: "Chile" }))).toEqual([
      "time zone",
      "alt text",
    ]);
    expect(
      gapsOf(pic({ taken: "2024-12-28 09:25:01", zone: "-03:00", town: "Ushuaia", alt: "Ice" })),
    ).toEqual([]);
    const before = { alt: "From the record" } as RecordFile;
    expect(
      gapsOf(pic({ country: "Chile", taken: "2024-12-28 09:25:01", zone: "Z" }), before),
    ).toEqual([]);
    // The site's own pictures, a talk's and a post's are no trip's: only alt text counts.
    for (const item of ["home", "talk", "post"] as const) {
      expect(gapsOf(pic(), undefined, item)).toEqual(["alt text"]);
      expect(gapsOf(pic({ alt: "Me" }), undefined, item)).toEqual([]);
    }
    expect(gapsOf(pic(), undefined, "album")).toEqual(["time", "alt text"]);
  });
});

describe("entryFor", { tags: ["sanity"] }, () => {
  test("a new picture's file, as the site checks it", () => {
    const e = entryFor(
      pic({
        taken: "2024-12-28 09:25:01",
        zone: "-03:00",
        town: "Ushuaia",
        alt: "A penguin",
        title: "Gentoo",
        headline: "A gentoo",
        what: ["penguin"],
        scene: ["Wildlife"],
      }),
      3,
      MADE,
      undefined,
      "keep",
    );
    expect(recordFileSchema.parse(e)).toEqual(e);
    expect(e.credit).toBeUndefined();
    expect(e).toMatchObject({
      n: 3,
      name: "a.jpg",
      version: "0123abcd",
      // Toolkit's name for the camera; a lens it doesn't list keeps its own.
      camera: "EOS R8",
      lens: "RF24-105mm",
      exposure: { focal: 35, aperture: 8, shutter: "1/500", iso: 100 },
      title: "Gentoo",
      alt: "A penguin",
      headline: "A gentoo",
      creator: "Mark Kurtz",
      copyright: "© 2024 Mark Kurtz",
      license: "CC BY-NC 4.0",
      tags: { what: ["penguin"], scene: ["Wildlife"] },
    });
    expect(e.draft).toBeUndefined();
  });

  test("a file's first license: public photos CC BY-NC; the site's own, a talk's and a post's reserved", () => {
    expect(licenseFor("album", "image")).toBe("CC BY-NC 4.0");
    expect(licenseFor("project", "video")).toBe("CC BY-NC 4.0");
    expect(licenseFor(undefined, "image")).toBe("CC BY-NC 4.0");
    for (const item of ["home", "talk", "post"] as const) {
      expect(licenseFor(item, "image")).toBe("All rights reserved");
      expect(licenseFor(item, "pdf")).toBe("All rights reserved");
      expect(licenseFor(item, "file")).toBeUndefined();
    }
    expect(licenseFor("paper", "pdf")).toBeUndefined();
    expect(licenseFor("project", "file")).toBeUndefined();
  });

  test("the record's words stay where the file has none, and its tags join by the mode", () => {
    const before = {
      ...entryFor(pic({ alt: "Old alt" }), 2, MADE, undefined, "add"),
      caption: "Old caption",
      credit: "Someone",
      license: "All rights reserved",
      tags: { what: ["ice"] },
    } as RecordFile;
    const now = pic({ caption: "New caption", what: ["penguin"] });
    expect(entryFor(now, 2, MADE, before, "add")).toMatchObject({
      alt: "Old alt",
      caption: "New caption",
      credit: "Someone",
      license: "All rights reserved",
      tags: { what: ["ice", "penguin"] },
    });
    expect(entryFor(now, 2, MADE, before, "keep").tags).toEqual({ what: ["ice"] });
    expect(entryFor(now, 2, MADE, before, "replace").tags).toEqual({ what: ["penguin"] });
    expect(madeOf(entryFor(now, 2, MADE, before, "add"))).toEqual(MADE);
    // An HDR picture's flag comes with its copies, and goes when they are made SDR.
    const hdr = entryFor(now, 2, { ...MADE, hdr: true }, before, "add");
    expect(hdr.hdr).toBe(true);
    expect(madeOf(hdr)).toEqual({ ...MADE, hdr: true });
    expect(entryFor(now, 2, MADE, hdr, "add").hdr).toBeUndefined();
    const sized = { ...before, priority: 2 } as RecordFile;
    expect(entryFor(now, 2, MADE, sized, "add")).toMatchObject({ priority: 2 });
  });

  test("a picture is a draft while it has no alt text, and goes live once it has some", () => {
    expect(entryFor(pic(), 1, MADE, undefined, "add").draft).toBe(true);
    const before = {
      ...entryFor(pic({ alt: "x" }), 1, MADE, undefined, "add"),
      draft: true,
    } as RecordFile;
    expect(entryFor(pic({ alt: "x" }), 1, MADE, before, "add").draft).toBeUndefined();
    // Held back before: it goes live now it has alt text, unless the item itself is a draft.
    expect(goesLive(pic({ alt: "x" }), before, {})).toBe(true);
    expect(goesLive(pic({ alt: "x" }), before, { draft: true })).toBe(false);
    const { alt: _alt, ...noAlt } = before;
    const { draft: _draft, ...live } = before;
    expect(goesLive(pic(), noAlt as RecordFile, {})).toBe(false);
    expect(goesLive(pic({ alt: "x" }), live as RecordFile, {})).toBe(false);
    expect(goesLive(undefined, before, {})).toBe(false);
    expect(goesLive({ ...pic({ alt: "x" }), kind: "pdf" } as Upload, before, {})).toBe(false);
  });

  test("a file's tags join the record's own, each once whatever its case", () => {
    const before = entryOf(pic({ what: ["seal"] }));
    const joined = (what: string[], scene: string[], mode: "add" | "replace") =>
      entryFor(pic({ what, scene }), 1, MADE, before, mode);
    expect(joined([], ["ice"], "add").tags).toEqual({ what: ["seal"], scene: ["ice"] });
    expect(joined(["Seal"], [], "add").tags).toEqual({ what: ["seal"] });
    expect(joined([], [], "replace")).not.toHaveProperty("tags");
  });
});

const check = (p: Upload, before?: RecordFile) => unreleasedIn(p, 1, before, "add");

describe("rights, releases and software", { tags: ["sanity"] }, () => {
  test("who took it, who to credit and its copyright", () => {
    const taken = "2023-05-01 10:00:00";
    expect(rightsOf({ taken })).toEqual({ creator: "Mark Kurtz", copyright: "© 2023 Mark Kurtz" });
    expect(rightsOf({ taken, creator: "Ana", credit: "Ana" })).toEqual({
      creator: "Ana",
      copyright: "© 2023 Ana",
    });
    const own = { creator: "Ana", credit: "Ana for Studio", copyright: "© Ana" };
    expect(rightsOf({}, own as RecordFile)).toEqual(own);
    // With no year taken there is no notice to make.
    expect(rightsOf({})).toEqual({ creator: "Mark Kurtz" });
  });

  test("named people need a release; pets and other files don't", () => {
    const who = { who: ["Smith family|Ana", "Pets|Rex"] };
    expect(check(pic(who))).toEqual(["Smith family|Ana"]);
    expect(check(pic({ ...who, release: "none" }))).toEqual(["Smith family|Ana"]);
    expect(check(pic({ ...who, release: "limited" }))).toEqual(["Smith family|Ana"]);
    expect(check(pic(who), { release: "unlimited" } as RecordFile)).toEqual([]);
    expect(check(pic({}), { n: 1, tags: { who: ["Ana"] } } as RecordFile)).toEqual(["Ana"]);
    expect(check(pic({ who: ["[Clients]|Pets|Rex"] }))).toEqual([]);
    expect(check(pic({ who: ["Pets"] }))).toEqual([]);
    expect(check(pic(who, { kind: "pdf" }))).toEqual([]);
  });

  test("its release and editing software in the record", () => {
    const e = entryFor(
      pic(
        { release: "not needed" },
        { info: info({ software: "Adobe Photoshop Lightroom Classic 14.1 (Macintosh)" }) },
      ),
      1,
      MADE,
      undefined,
      "add",
    );
    expect(e).toMatchObject({ release: "not needed", software: "Adobe Lightroom" });
    expect(entryFor(pic({}, { kind: "pdf" }), 1, MADE, undefined, "add").software).toBeUndefined();
    const other = pic({}, { info: info({ software: "Capture One 23 v16.2.1" }) });
    expect(entryFor(other, 1, MADE, undefined, "add").software).toBe("Capture One");
  });
});
