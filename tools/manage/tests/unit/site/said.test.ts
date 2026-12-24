// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What a change to a page's pictures or the settings is, in the panel's terms, and the Undo of
// one such line: only the pictures, or the part of them, or the setting it names.
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { describe, expect, test } from "vitest";
import { StaleError, stampOf } from "../../../src/site/document.ts";
import { placeWords, recordSaid, siteSaid, undoSaid } from "../../../src/site/said.ts";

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
    expect(placeWords({ town: "Ushuaia", code: "AR" })).toBe("Ushuaia, AR");
    expect(placeWords({ country: "Antarctica" })).toBe("Antarctica");
    expect(placeWords({ pin: [-62.97, -60.65] })).toBe("62.97°S 60.65°W");
    expect(placeWords({ pin: [40.5, 2.25] })).toBe("40.50°N 2.25°E");
    expect(placeWords("odd")).toBeUndefined();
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
  const content = mkdtempSync(join(tmpdir(), "manage-said-"));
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

  test("pictures added are taken off; pictures taken off come back in their place", () => {
    const content = folderWith(here);
    undoSaid(content, FILE, stampOf(here), live, { kind: "pictures", how: "added", ns: [4] });
    const after = readFileSync(join(content, FILE), "utf8");
    expect((parse(after) as { files: { n: number }[] }).files.map((f) => f.n)).toEqual([1, 2]);
    undoSaid(content, FILE, stampOf(after), live, { kind: "pictures", how: "removed", ns: [3] });
    const back = parse(readFileSync(join(content, FILE), "utf8")) as { files: { n: number }[] };
    expect(back.files.map((f) => f.n)).toEqual([1, 2, 3]);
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
    expect(() =>
      undoSaid(content, FILE, stampOf(here), live, { kind: "setting", path: ["labels", "a"] }),
    ).toThrow(/isn't the site's settings/);
  });

  test("a setting goes back as live has it, the rest of the file as written", () => {
    const content = mkdtempSync(join(tmpdir(), "manage-said-"));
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
