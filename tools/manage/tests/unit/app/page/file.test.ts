// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// An album's page document, read into the layout the site draws from it, so a Sync can say what
// it names that the Sync takes away.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { readPage } from "../../../../src/app/page/file.ts";
import { siteCopy } from "../../../helpers/site.ts";

const ANT = "studio/albums/antarctica";
let site = "";
let file = "";

/** A page document as Mark writes one: comments, one-line lists, keys of his own. */
const HAND = `# The Antarctica trip.
title: Silence at the Bottom of the World
summary: Kayaking with penguins.
date: 2024-12-23
until: 2025-01-03
tags: [photo]
top: behind # over the photo
covers: [3, 1]
facts:
  region: Polar # the album's own key
  place: The Antarctic Peninsula
  camera: Canon EOS R8
  editor: Adobe Lightroom
body:
  - text: Ending 2024 in Antarctica.
  - note: Hello.
    id: hello
    before: 1 # by the first
  # The days on the water.
  - section: At sea # two days
    id: at-sea
    from: 2024-12-24
    to: 2024-12-25
  - place: { section: at-sea }
    id: map
    look: map-card
    end: true
  - section:
    id: ice
    what: [Ice]
`;

/** The facts an album's page needs, and nothing else. */
const BARE = `title: A
summary: B.
date: 2024-12-23
tags: [photo]
facts:
  region: Polar
  place: Here
  camera: Canon EOS R8
  editor: Adobe Lightroom
`;

beforeEach(() => {
  site = siteCopy();
  vi.stubEnv("MANAGE_SITE", site);
  file = join(site, "src/content", ANT, "page.yaml");
  writeFileSync(file, HAND);
  return () => vi.unstubAllEnvs();
});

describe("reading a page", { tags: ["smoke"] }, () => {
  test("its layout, its head, and a stamp of the file", () => {
    const read = readPage(ANT);
    expect(read).toMatchObject({
      kind: "page",
      file: `src/content/${ANT}/page.yaml`,
      head: { title: "Silence at the Bottom of the World", date: "2024-12-23" },
      problems: [],
    });
    expect(read.stamp).toMatch(/^[0-9a-f]{16}$/);
    expect(read.layout).toMatchObject({
      flow: "time",
      top: { layout: "behind", covers: [3, 1] },
      intro: "Ending 2024 in Antarctica.",
    });
    expect(read.layout.sections.map((s) => s.id)).toEqual(["at-sea", "ice"]);
    expect(read.layout.blocks.map((b) => [b.id, b.at])).toEqual([
      ["hello", { before: 1 }],
      ["map", { end: "at-sea" }],
    ]);
    expect(read.head).toMatchObject({ summary: "Kayaking with penguins." });
  });

  test("a talk has no page; a page missing, unreadable or wrong says why", () => {
    expect(readPage("professional/speaking/what-survives-compression")).toMatchObject({
      kind: "none",
      stamp: "none",
    });
    writeFileSync(file, "title: [unclosed\n");
    expect(readPage(ANT).problems[0]).toContain("page.yaml");
    // A problem is named where it is in page.yaml: a row, or a fact.
    writeFileSync(file, `${BARE}body:\n  - note: 3\n`);
    expect(readPage(ANT).problems.join("\n")).toContain("body.0.note");
    writeFileSync(file, BARE.replace("  region: Polar\n", ""));
    expect(readPage(ANT).problems.join("\n")).toContain("facts.region");
    writeFileSync(file, `${BARE}sections: []\n`);
    expect(readPage(ANT).problems.join("\n")).toContain("sections");
    rmSync(file);
    expect(readPage(ANT)).toMatchObject({
      kind: "page",
      stamp: "none",
      problems: [`src/content/${ANT}/page.yaml isn't there`],
    });
  });

  test("a page's head has its title, summary and date", () => {
    writeFileSync(file, BARE);
    expect(readPage(ANT).head).toEqual({ title: "A", summary: "B.", date: "2024-12-23" });
    const talk = readPage("professional/speaking/what-survives-compression");
    expect(talk.kind).toBe("none");
  });
});

describe("a client gallery's page", { tags: ["smoke"] }, () => {
  const LEE = "studio/clients/lee";

  test("lives in its folder's gallery.yaml, read in the short form or the long", () => {
    const folder = join(site, "Lee party");
    mkdirSync(folder);
    expect(readPage(LEE)).toMatchObject({ kind: "none" });
    expect(readPage(LEE, folder)).toMatchObject({
      kind: "page",
      head: { title: "Lee party" },
      layout: { flow: "time", sections: [], blocks: [] },
      problems: [],
    });
    const yaml = join(folder, "gallery.yaml");
    writeFileSync(
      yaml,
      "title: Lee turns 30 # the party\ndate: 2026-06-14\ntop: behind\ncovers: [p1]\nbody:\n  - text: Welcome!\n  - note: Hi.\n    id: hi\n    after: p1\n",
    );
    const short = readPage(LEE, folder);
    expect(short).toMatchObject({
      head: { title: "Lee turns 30", date: "2026-06-14" },
      layout: {
        top: { layout: "behind", covers: ["p1"] },
        intro: "Welcome!",
        flow: "time",
        sections: [],
      },
      problems: [],
    });
    expect(short.layout.blocks.map((b) => [b.id, b.at])).toEqual([["hi", { after: "p1" }]]);
    // The long form, from before, reads as the very same page.
    writeFileSync(
      yaml,
      "title: Lee turns 30\ndate: 2026-06-14\ntop: {layout: behind, covers: [p1]}\nintro: Welcome!\nblocks:\n  - id: hi\n    type: note\n    text: Hi.\n    at: {after: p1}\n",
    );
    expect(readPage(LEE, folder).layout).toEqual(short.layout);
    expect(readPage(LEE, join(folder, "gone"))).toMatchObject({
      stamp: "none",
      problems: [`${join(folder, "gone")} isn't plugged in`],
    });
    writeFileSync(yaml, "title: [unclosed\n");
    expect(readPage(LEE, folder).problems[0]).toMatch(/./);
    writeFileSync(yaml, "body:\n  - text: 3\n");
    expect(readPage(LEE, folder)).toMatchObject({
      head: { title: "Lee party" },
      problems: [expect.stringMatching(/^body\.0/)],
    });
  });
});
