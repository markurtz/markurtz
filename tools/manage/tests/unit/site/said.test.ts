// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What a change to a page's pictures or the settings is, in the panel's terms, and the Undo of
// one such line: only the pictures, or the part of them, or the setting it names.
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { tempDir } from "@markurtz/testing/fs";
import { describe, expect, test } from "vitest";
import { StaleError } from "../../../src/site/document.ts";
import { stampOf } from "../../../src/site/files.ts";
import { gearSaid, recordSaid, siteSaid, undoSaid } from "../../../src/site/said.ts";
import { readTicked, writeTicked } from "../../../src/sync/ticked.ts";

const pic = (n: number, more: Record<string, unknown> = {}) => ({
  n,
  kind: "image",
  name: `IMG_${n}.JPG`,
  fingerprint: "f".repeat(64),
  version: "0a1b2c3d",
  width: 480,
  height: 320,
  widths: [480],
  alt: "Ice",
  license: "CC BY-NC 4.0",
  ...more,
});

const record = (files: unknown[]) => ({ kind: "album", next: 9, files });

/** What is said of a picture given this place. */
const named = (place: unknown): unknown =>
  recordSaid(record([pic(1)]), record([pic(1, { place })]))[0];

/** The place of a picture changed, to these words when it can be said in some. */
const said = (to?: string) => ({
  kind: "aspect",
  aspect: "place",
  ns: [1],
  names: ["IMG_1.JPG"],
  ...(to === undefined ? {} : { to }),
});

describe("a record's changes, said", { tags: ["smoke"] }, () => {
  test("pictures added and taken off, then each part changed, in order", () => {
    const was = record([pic(1), pic(2), pic(3), pic(4)]);
    const now = record([
      pic(1, { alt: "Penguins", place: { town: "Ushuaia", code: "AR" } }),
      pic(2, { place: { town: "Ushuaia", code: "AR" }, version: "11111111" }),
      pic(3, { taken: "2024-12-28T09:25:01-03:00", draft: true }),
      pic(5),
      pic(6),
    ]);
    expect(recordSaid(was, now)).toEqual([
      { kind: "pictures", how: "added", ns: [5, 6], names: ["IMG_5.JPG", "IMG_6.JPG"] },
      { kind: "pictures", how: "removed", ns: [4], names: ["IMG_4.JPG"] },
      { kind: "aspect", aspect: "words", ns: [1], names: ["IMG_1.JPG"] },
      {
        kind: "aspect",
        aspect: "place",
        ns: [1, 2],
        names: ["IMG_1.JPG", "IMG_2.JPG"],
        to: "Ushuaia, AR",
      },
      { kind: "aspect", aspect: "time", ns: [3], names: ["IMG_3.JPG"] },
      { kind: "aspect", aspect: "draft", ns: [3], names: ["IMG_3.JPG"], to: "draft" },
      { kind: "aspect", aspect: "copy", ns: [2], names: ["IMG_2.JPG"] },
    ]);
  });

  test("a new record is every picture added; only its runs moved is one line; the same is none", () => {
    expect(recordSaid(undefined, record([pic(1)]))).toEqual([
      { kind: "pictures", how: "added", ns: [1], names: ["IMG_1.JPG"] },
    ]);
    expect(recordSaid(record([pic(1)]), { ...record([pic(1)]), next: 10 })).toEqual([
      { kind: "record" },
    ]);
    expect(recordSaid(record([pic(1)]), record([pic(1)]))).toEqual([]);
  });

  test("a place by its town, its country, or its point", () => {
    expect(named({ town: "Ushuaia", code: "AR" })).toEqual(said("Ushuaia, AR"));
    expect(named({ country: "Antarctica" })).toEqual(said("Antarctica"));
    expect(named({ pin: [-62.97, -60.65] })).toEqual(said("62.97°S 60.65°W"));
    expect(named({ pin: [40.5, 2.25] })).toEqual(said("40.50°N 2.25°E"));
    expect(named("odd")).toEqual(said());
    expect(named({ pin: ["a", 2] })).toEqual(said());
  });
});

describe("the settings' changes, said", { tags: ["smoke"] }, () => {
  test("a list that gained or lost values, one that is new, and any other setting", () => {
    expect(
      siteSaid(
        {
          labels: { media: { what: ["Birds"] }, studio: { region: ["Polar"] } },
          weights: { a: 1 },
        },
        {
          labels: {
            media: { what: ["Birds", "Animals|Penguins"], who: ["Mark"] },
            studio: { region: [] },
          },
          weights: { a: 2 },
        },
      ),
    ).toEqual([
      {
        kind: "list",
        path: ["labels", "media", "what"],
        added: ["Animals|Penguins"],
        removed: [],
      },
      { kind: "list", path: ["labels", "media", "who"], added: ["Mark"], removed: [] },
      { kind: "list", path: ["labels", "studio", "region"], added: [], removed: ["Polar"] },
      { kind: "setting", path: ["weights", "a"], how: "changed" },
    ]);
    expect(siteSaid({ a: [1, 2] }, { a: [2, 1] })).toEqual([
      { kind: "setting", path: ["a"], how: "changed" },
    ]);
  });
});

/** A content folder holding one album's record as written here. */
const folderWith = (text: string) => {
  const content = tempDir();
  mkdirSync(join(content, "studio/albums/a"), { recursive: true });
  writeFileSync(join(content, "studio/albums/a/media.yaml"), text);
  return content;
};

const FILE = "studio/albums/a/media.yaml";
const yaml = (r: unknown) => JSON.stringify(r);

describe("undo of one line", { tags: ["smoke"] }, () => {
  const live = yaml(record([pic(1), pic(2), pic(3)]));
  const here = yaml(
    record([
      pic(1, { alt: "Penguins", place: { town: "Ushuaia" } }),
      pic(2, { alt: "Seals" }),
      pic(4),
    ]),
  );

  test("a part on some pictures goes back as live has it, every other part and picture kept", () => {
    const content = folderWith(here);
    undoSaid(content, FILE, stampOf(here), live, { kind: "aspect", aspect: "words", ns: [1] });
    const files = (
      parse(readFileSync(join(content, FILE), "utf8")) as { files: Record<string, unknown>[] }
    ).files;
    expect(files.map((f) => [f["n"], f["alt"], f["place"]])).toEqual([
      [1, "Ice", { town: "Ushuaia" }],
      [2, "Seals", undefined],
      [4, "Ice", undefined],
    ]);
  });

  test("a part live never had is taken off; a record live never had keeps its pictures", () => {
    const pinned = yaml(record([pic(1, { title: "Ice field" }), pic(4)]));
    const content = folderWith(pinned);
    undoSaid(content, FILE, stampOf(pinned), live, { kind: "aspect", aspect: "words", ns: [1, 4] });
    const after = readFileSync(join(content, FILE), "utf8");
    const files = (parse(after) as { files: Record<string, unknown>[] }).files;
    expect(files.map((f) => [f["n"], f["title"]])).toEqual([
      [1, undefined],
      [4, undefined],
    ]);
    // Nothing live to go back to: the line's pictures stay as they are.
    undoSaid(content, FILE, stampOf(after), undefined, {
      kind: "aspect",
      aspect: "words",
      ns: [1],
    });
    expect(
      (parse(readFileSync(join(content, FILE), "utf8")) as { files: unknown[] }).files,
    ).toHaveLength(2);
  });

  test("pictures added are taken off; pictures taken off come back in their place", () => {
    const content = folderWith(here);
    undoSaid(content, FILE, stampOf(here), live, { kind: "pictures", how: "added", ns: [4] });
    const after = readFileSync(join(content, FILE), "utf8");
    expect((parse(after) as { files: { n: number }[] }).files.map((f) => f.n)).toEqual([1, 2]);
    undoSaid(content, FILE, stampOf(after), live, { kind: "pictures", how: "removed", ns: [3] });
    const back = parse(readFileSync(join(content, FILE), "utf8")) as { files: { n: number }[] };
    expect(back.files.map((f) => f.n)).toEqual([1, 2, 3]);
    // The page's ticked list goes with them: the picture put back is ticked again, so the next
    // send leaves it on the page.
    expect(readTicked("studio/albums/a").ticked).toEqual([
      { fingerprint: "f".repeat(64), name: "IMG_3.JPG" },
    ]);
  });

  test("a picture ticked and put on the page is unticked when its line is undone", () => {
    const added = yaml(record([pic(1), pic(5, { fingerprint: "e".repeat(64) })]));
    const content = folderWith(added);
    const mine = { fingerprint: "e".repeat(64), name: "IMG_5.JPG", file: "/shots/IMG_5.JPG" };
    writeTicked("studio/albums/a", { on: [mine] }, readTicked("studio/albums/a").stamp);
    undoSaid(content, FILE, stampOf(added), yaml(record([pic(1)])), {
      kind: "pictures",
      how: "added",
      ns: [5],
    });
    expect(readTicked("studio/albums/a").ticked).toEqual([]);
  });

  test("once its pictures are as live has them, the record goes back whole, next number too", () => {
    const was = "kind: album\nnext: 2\nfiles:\n  - n: 1\n    file: a.jpg\n";
    const now =
      "kind: album\nnext: 3\nfiles:\n  - n: 1\n    file: a.jpg\n  - n: 2\n    file: b.jpg\n";
    const content = folderWith(now);
    undoSaid(content, FILE, stampOf(now), was, { kind: "pictures", how: "added", ns: [2] });
    expect(readFileSync(join(content, FILE), "utf8")).toBe(was);
  });

  test("refused over a changed file, outside a record, or climbing out", () => {
    const content = folderWith(here);
    const key = { kind: "aspect", aspect: "words", ns: [1] } as const;
    expect(() => undoSaid(content, FILE, "old", live, key)).toThrow(StaleError);
    expect(() => undoSaid(content, "studio/albums/a/page.yaml", "x", live, key)).toThrow(
      /isn't a page's media.yaml/,
    );
    expect(() => undoSaid(content, "../x/media.yaml", "x", live, key)).toThrow(
      /isn't in the content folder/,
    );
    expect(() => undoSaid(content, "studio\\albums/a/media.yaml", "x", live, key)).toThrow(
      /isn't in the content folder/,
    );
    // A folder that is a link to one elsewhere is not in the content folder: nothing is written.
    const away = tempDir();
    mkdirSync(join(away, "a"));
    writeFileSync(join(away, "a/media.yaml"), here);
    symlinkSync(away, join(content, "lab"));
    expect(() => undoSaid(content, "lab/a/media.yaml", stampOf(here), live, key)).toThrow(
      "lab/a/media.yaml isn't in the content folder",
    );
    expect(readFileSync(join(away, "a/media.yaml"), "utf8")).toBe(here);
    expect(() =>
      undoSaid(content, FILE, stampOf(here), live, { kind: "setting", path: ["labels", "a"] }),
    ).toThrow(/isn't the site's settings/);
    // A record here that doesn't read as one isn't undone line by line.
    const torn = "files: 3\n";
    expect(() => undoSaid(folderWith(torn), FILE, stampOf(torn), live, key)).toThrow(
      /can't be read as a media record/,
    );
    const broken = "files: [\n";
    expect(() => undoSaid(folderWith(broken), FILE, stampOf(broken), live, key)).toThrow(
      /can't be read as a media record/,
    );
  });

  test("a setting goes back as live has it, the rest of the file as written", () => {
    const content = tempDir();
    const now =
      "# Settings.\nlabels:\n  studio:\n    region: [Polar, Europe]\n    kind: [photo, video]\n";
    writeFileSync(join(content, "site.yaml"), now);
    undoSaid(
      content,
      "site.yaml",
      stampOf(now),
      "labels:\n  studio:\n    region: [Polar]\n    kind: [photo]\n",
      { kind: "setting", path: ["labels", "studio", "region"] },
    );
    const after = readFileSync(join(content, "site.yaml"), "utf8");
    expect(after).toContain("# Settings.");
    expect(parse(after)).toEqual({
      labels: { studio: { region: ["Polar"], kind: ["photo", "video"] } },
    });
  });
});

/** A Toolkit page with one gear row of lenses, in these groups. */
const page = (groups: Record<string, unknown[]>, extra: Record<string, unknown> = {}) => ({
  title: "Toolkit",
  body: [{ section: "Photography" }, { gear: "Lenses", groups, ...extra }],
});

describe("a page's gear, said", { tags: ["smoke"] }, () => {
  test("names each group's gear that came or went, an item with a reason by its name", () => {
    expect(
      gearSaid(
        page({ Wide: ["RF16mm"], Tele: [{ "RF100-400mm": "Light." }, "RF200-800mm"] }),
        page({ Wide: ["RF16mm", "RF15-35mm"], Tele: [{ "RF100-400mm": "Light." }] }),
      ),
    ).toEqual([
      { where: "Lenses › Wide", added: ["RF15-35mm"], removed: [] },
      { where: "Lenses › Tele", added: [], removed: ["RF200-800mm"] },
    ]);
    // An odd item has no name, and reads as one all the same.
    expect(gearSaid(page({ Odd: [1] }), page({ Odd: [1, "X"] }))).toEqual([
      { where: "Lenses › Odd", added: ["X"], removed: [] },
    ]);
  });

  test("says nothing when the body changed in any other way", () => {
    const one = page({ Wide: ["RF16mm"] });
    // Nothing moved; no body; a row added; a row that isn't gear changed.
    expect(gearSaid(one, one)).toBeUndefined();
    expect(gearSaid({ title: "T" }, one)).toBeUndefined();
    expect(gearSaid(one, { ...one, body: [...one.body, { text: "Hi." }] })).toBeUndefined();
    expect(gearSaid(one, { ...one, body: [{ section: "Photos" }, one.body[1]] })).toBeUndefined();
    // A gear row's own words, a group added, or an item's reason changed.
    expect(gearSaid(one, page({ Wide: ["RF16mm"] }, { summary: "New." }))).toBeUndefined();
    expect(gearSaid(one, page({ Wide: ["RF16mm"], Tele: [] }))).toBeUndefined();
    expect(
      gearSaid(page({ Wide: [{ RF16mm: "Small." }] }), page({ Wide: [{ RF16mm: "Tiny." }] })),
    ).toBeUndefined();
    // A group that isn't a list reads as an empty one.
    expect(
      gearSaid(page({ Wide: "RF16mm" as unknown as unknown[] }), page({ Wide: ["X"] })),
    ).toEqual([{ where: "Lenses › Wide", added: ["X"], removed: [] }]);
  });
});
