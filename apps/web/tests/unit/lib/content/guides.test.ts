// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A project's guide (guide.cook): read by the recipe parser into materials, tools, parts, steps,
// waits and notes; each tool a name in Toolkit; a step's photo picked in page.yaml by its number;
// and every mistake stops the build, naming the file. The sample guide is the tests' own
// (tests/fixtures/guides/), never on the site.
// @vitest-environment node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { tempDir } from "@markurtz/testing/fs";
import { content } from "../../../../src/lib/content";
import { ContentError } from "../../../../src/lib/content/problems";
import { hasGuide, readGuides, type Guide } from "../../../../src/lib/content/guides";
import { gearIndex } from "../../../../src/lib/toolkit";
import { buildRecord, buildRecordFile } from "../../../helpers/builders";

const SAMPLE = readFileSync(`tests/fixtures/guides/couches/${"guide.cook"}`, "utf8");
const gear = gearIndex(content.toolkit);

/** A record with photos 1 and 2, a draft photo 3 and a PDF 4. */
const record = buildRecord({
  kind: "project",
  files: [
    buildRecordFile({ n: 1 }),
    buildRecordFile({ n: 2 }),
    buildRecordFile({ n: 3, draft: true }),
    buildRecordFile({ n: 4, kind: "pdf", name: "plans.pdf", bytes: 100, widths: undefined }),
  ],
});

/** A folder of projects: each slug's guide text, or none. */
const projectsDir = (guides: Record<string, string | undefined>): string => {
  const dir = tempDir({});
  for (const [slug, text] of Object.entries(guides)) {
    mkdirSync(join(dir, slug), { recursive: true });
    if (text !== undefined) writeFileSync(join(dir, slug, "guide.cook"), text);
  }
  return dir;
};

/** The couches' guide, read from a folder of its own, with its page's step photos. */
const guideOf = (
  text: string,
  steps?: Record<string, number>,
  records = new Map([["lab/projects/couches", record]]),
  dir = projectsDir({ couches: text }),
) => readGuides(dir, [{ slug: "couches", steps }], gear, records).get("couches") as Guide;

/** The problems a guide stops the build with, or none. */
const problems = (
  text: string,
  photos?: Record<string, number>,
): { file: string; issues: readonly string[] } | undefined => {
  const dir = projectsDir({ couches: text });
  try {
    guideOf(text, photos, undefined, dir);
    return undefined;
  } catch (e) {
    expect(e).toBeInstanceOf(ContentError);
    const err = e as ContentError;
    // Its path inside the projects' folder.
    return { file: err.file.slice(dir.length + 1), issues: err.issues };
  }
};

describe("a project's guide", { tags: ["sanity"] }, () => {
  test("reads materials, tools, parts, numbered steps, waits and notes", () => {
    const g = guideOf(SAMPLE, { 1: 2 });
    expect(g.materials.map((m) => [m.name, m.amount?.from, m.amount?.fixed])).toEqual([
      ["2x4 boards", 6, false],
      ["wood glue", 2, false],
      ["screws", 24, false],
      ["corner brackets", 4, true],
    ]);
    expect(g.tools).toEqual(["Ryobi table saw", "Ryobi sanders", "Ryobi drills"]);
    expect(g.sections.map((s) => [s.name, s.steps.map((st) => st.n)])).toEqual([
      ["Cut the frame", [1, 2]],
      ["Put it together", [3, 4]],
    ]);
    const wait = g.sections[1]?.steps[0]?.parts.find((p) => p.kind === "timer");
    expect(wait).toMatchObject({ kind: "timer", amount: { from: 30, unit: "minutes" } });
    expect(g.sections[1]?.steps[1]?.uses).toEqual([2, 3]);
    expect(g.notes).toEqual(["Check the frame is square before the glue sets."]);
    expect(g.photos).toEqual({ 1: 2 });
    expect(hasGuide(g)).toBe(true);
  });

  test("a guide of steps with no materials reads, but has nothing to show", () => {
    const g = guideOf("Sand it with the #Ryobi sanders{}.\n");
    expect(g.sections.flatMap((s) => s.steps)).toHaveLength(1);
    expect(hasGuide(g)).toBe(false);
    expect(hasGuide(undefined)).toBe(false);
  });

  test("an unknown tool, a recipe link, an unreadable unit and no steps each stop the build", () => {
    expect(problems("Cut @wood{1%m²} with the #laser cutter{}.\n")).toEqual({
      file: "couches/guide.cook",
      issues: [
        'wood: the unit "m²" can\'t be read',
        '#laser cutter: "laser cutter" isn\'t in Toolkit; use its name there (src/content/toolkit/page.yaml)',
      ],
    });
    expect(problems("Add @./chili{} to the pot.\n")?.issues).toEqual([
      "chili: a guide's materials can't link a recipe",
    ]);
    expect(problems("> Only a note.\n")?.issues).toEqual(["the guide has no steps"]);
    expect(problems("")?.issues).toEqual(["the guide has no steps"]);
  });

  test("a guide takes no facts at the top", () => {
    expect(problems("---\nservings: 2\n---\n\nCut @wood{1}.\n")?.issues).toEqual([
      "a guide has no facts at the top; start with its steps",
    ]);
  });

  test("a step photo must be a step the guide has and a shown photo in media.yaml", () => {
    expect(problems(SAMPLE, { 5: 1, 2: 3, 3: 4, 4: 9 })).toEqual({
      file: "couches/page.yaml",
      issues: [
        "steps.2: item 3 isn't a shown photo in media.yaml",
        "steps.3: item 4 isn't a shown photo in media.yaml",
        "steps.4: item 9 isn't a shown photo in media.yaml",
        "steps.5: the guide has no step 5",
      ],
    });
    expect(() => guideOf(SAMPLE, { 1: 1 }, new Map())).toThrow(/item 1 isn't/);
  });
});

describe("the projects' guides", { tags: ["sanity"] }, () => {
  test("are read for the projects that have a guide file, by slug", () => {
    const dir = projectsDir({ couches: SAMPLE, bench: undefined });
    const guides = readGuides(
      dir,
      [{ slug: "couches", steps: { 3: 1 } }, { slug: "bench" }],
      gear,
      new Map([["lab/projects/couches", record]]),
    );
    expect([...guides.keys()]).toEqual(["couches"]);
    expect(guides.get("couches")?.photos).toEqual({ 3: 1 });
  });

  test("step photos without a guide file stop the build", () => {
    const dir = projectsDir({ bench: undefined });
    expect(() => readGuides(dir, [{ slug: "bench", steps: { 1: 1 } }], gear, new Map())).toThrow(
      ContentError,
    );
    expect(readGuides(dir, [{ slug: "bench", steps: {} }], gear, new Map()).size).toBe(0);
  });

  test("a draft project's guide isn't read, though its step photos name a draft record", () => {
    const dir = projectsDir({ couches: SAMPLE });
    const projects = [{ slug: "couches", steps: { 3: 1 } }];
    expect(() => readGuides(dir, projects, gear, new Map())).toThrow(ContentError);
    const drafts = new Set(["lab/projects/couches"]);
    expect(readGuides(dir, projects, gear, new Map(), drafts).size).toBe(0);
  });
});
