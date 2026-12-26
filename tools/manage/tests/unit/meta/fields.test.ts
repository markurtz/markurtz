// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The table of the facts that are plain words: read back from wherever they are written.
import { describe, expect, test } from "vitest";
import { type FileInfo, noFacts, READ_TAGS, readRow } from "../../../src/meta/facts.ts";
import { FIELD_ROWS, tagsRead } from "../../../src/meta/fields.ts";
import { writesFor } from "../../../src/meta/write.ts";
import { factArgs, SHOWN } from "../../../src/sync/make/clean.ts";

/** What exiftool would read back of these assignments, by tag. */
const rowOf = (file: string, args: readonly string[]) => ({
  SourceFile: file,
  ...Object.fromEntries(args.map((a) => a.slice(1).split("=") as [string, string])),
});

/** Every fact in the table, each with words of its own. */
const words = Object.fromEntries(FIELD_ROWS.map((row) => [row.fact, `the ${row.fact}`]));

const KINDS: [FileInfo["kind"], string][] = [
  ["image", "/a.jpg"],
  ["raw", "/a.nef"],
  ["video", "/a.mp4"],
  ["pdf", "/a.pdf"],
];

describe("the facts that are plain words", { tags: ["smoke"] }, () => {
  test.each(KINDS)(
    "each written into a %s is read back, in the file and its sidecar",
    (kind, file) => {
      const facts = { ...noFacts(), ...words };
      const info: FileInfo = { file, kind, present: new Set(), tree: [] };
      const { file: own, sidecar } = writesFor(info, facts, new Set(FIELD_ROWS.map((r) => r.fact)));
      const kept = FIELD_ROWS.filter((row) => kind !== "pdf" || row.place !== true);
      const want = Object.fromEntries(kept.map((row) => [row.fact, words[row.fact]]));
      for (const args of [own, sidecar]) {
        const read = readRow(rowOf(file, args)).facts;
        expect(
          Object.fromEntries(
            FIELD_ROWS.flatMap(({ fact }) => (fact in read ? [[fact, read[fact]]] : [])),
          ),
        ).toEqual(want);
      }
    },
  );

  test("a file's own older copies are written with the new words, so none is read in their place", () => {
    for (const row of FIELD_ROWS) {
      const tags = tagsRead(row);
      expect(READ_TAGS).toEqual(expect.arrayContaining(tags.map((t) => `-${t}`)));
      // Where only the last tag holds it, that is still what is read.
      const last = tags.at(-1) as string;
      expect(readRow({ SourceFile: "/a.jpg", [last]: "old" }).facts[row.fact]).toBe("old");
      const info: FileInfo = {
        file: "/a.jpg",
        kind: "image",
        present: new Set(row.older),
        tree: [],
      };
      const facts = { ...noFacts(), [row.fact]: "new" };
      const written = rowOf("/a.jpg", writesFor(info, facts, new Set([row.fact])).file);
      for (const tag of [row.xmp, ...row.older]) expect(written).toHaveProperty([tag], "new");
    }
  });

  test("a client's file is given no fact but those the site shows", () => {
    const facts = {
      ...noFacts(),
      ...words,
      taken: "2026-06-14 15:00:00.25",
      zone: "+02:00",
      lat: 44.8,
      lon: 20.4,
      rating: 5,
      release: "none" as const,
      who: ["Ana", "Pets|Rex"],
      what: ["Animals|Seal"],
      scene: ["Night"],
    };
    const camera = { make: "Canon", model: "EOS R8", lens: "RF 50mm" };
    for (const [kind, file] of KINDS.slice(0, 3)) {
      const info: FileInfo = { file, kind, present: new Set(), tree: [], ...camera };
      const args = factArgs({ file, kind, info, facts } as Parameters<typeof factArgs>[0]);
      const tags = args.filter((a) => a.startsWith("-") && !a.startsWith("-tagsFromFile"));
      expect(tags.length).toBeGreaterThan(10);
      for (const tag of tags) expect(SHOWN).toContain(tag.slice(1).split("=")[0]);
    }
  });
});
