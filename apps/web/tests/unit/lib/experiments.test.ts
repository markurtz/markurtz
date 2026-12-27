// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Lab's experiments: read from their folders by the experiment kind, as list items, and what their
// pages show beside their words.
// @vitest-environment node
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  readExperiments,
  withPictures,
  type Experiment,
} from "../../../src/lib/content/experiments";
import { draftSlugs } from "../../../src/lib/content/drafts";
import { ContentError } from "../../../src/lib/content/problems";
import { experimentChips, relatedCards } from "../../../src/lib/experiments";
import { pageContext } from "../../../src/lib/html";
import { experimentItems } from "../../../src/lib/items";
import { tempDir } from "@markurtz/testing/fs";
import { contentCopy } from "../../helpers/content-copy";
import { buildRecord, buildRecordFile } from "../../helpers/builders";

/** A copy of src/content/ with these experiments, by slug, each its page.yaml. */
const withExperiments = (pages: Record<string, string>): string => {
  const root = contentCopy();
  for (const [slug, text] of Object.entries(pages)) {
    mkdirSync(join(root, "lab", "experiments", slug));
    writeFileSync(join(root, "lab", "experiments", slug, "page.yaml"), text);
  }
  return root;
};

const DONE = `title: Does 4-bit hold up?
summary: Quantized Llama on long tasks.
date: 2026-11
top: side
facts:
  status: Done
  question: Does a 4-bit model lose more as the context grows?
  setup: Llama at FP16 and 4-bit.
  result: Within **one point**.
  related: [/professional/software/guidellm, /blog/2022-state-of-competitive-ml-the-downfall-of-tensorflow]
body:
  - text: Next, a longer set.
  - section: Numbers
  - text: The gap opened past 64k.
`;

const RUNNING = `title: How wet can sourdough go?
date: 2025
facts:
  status: Running
  question: When does the dough stop holding shape?
  setup: Five loaves.
`;

/** One experiment as the reader gives it. */
const experiment = (more: Partial<Experiment> = {}): Experiment => ({
  slug: "x",
  title: "X",
  date: "2026",
  year: 2026,
  status: "Done",
  tags: [],
  question: "Q",
  setup: "S",
  related: [],
  layout: { flow: "written", sections: [], blocks: [] },
  ...more,
});

/** An experiment's record with two pictures. */
const two = buildRecord({
  kind: "experiment",
  files: [buildRecordFile({ n: 1 }), buildRecordFile({ n: 2 })],
});
const none = { records: new Map(), drafts: new Set<string>() };
/** withPictures with a stray experiment record, live or draft. */
const stray = (live: boolean) => () =>
  withPictures([experiment()], {
    records: new Map(live ? [["lab/experiments/nowhere", two]] : []),
    drafts: new Set(live ? [] : ["lab/experiments/nowhere"]),
  });
/** An experiment whose page names these covers. */
const covered = (covers?: [number, ...number[]]): Experiment =>
  experiment({
    layout: { flow: "written", sections: [], blocks: [], ...(covers && { top: { covers } }) },
  });
/** withPictures for a page whose cover its record lacks. */
const lostCover = () =>
  withPictures([covered([9])], {
    records: new Map([["lab/experiments/x", two]]),
    drafts: new Set(),
  });

describe("withPictures", { tags: ["sanity"] }, () => {
  test("an experiment with a media record takes its photo: its first cover, else its first picture", () => {
    const records = new Map([["lab/experiments/x", two]]);
    const at = (covers?: [number, ...number[]]): string | undefined =>
      withPictures([covered(covers)], { records, drafts: new Set() })[0]?.image;
    expect([at([2]), at()]).toEqual(["lab/experiments/x/02", "lab/experiments/x/01"]);
    // One with no record has no photo, and is no problem.
    expect(withPictures([experiment()], none)).toEqual([experiment()]);
  });

  test("a record for an experiment the site doesn't have fails, live or draft", () => {
    for (const run of [stray(true), stray(false)]) {
      expect(run).toThrow(ContentError);
      expect(run).toThrow('lab/experiments/nowhere/media.yaml: no experiment "nowhere"');
    }
  });

  test("a draft experiment a build leaves out is no stray, though its record is among the drafts", () => {
    const root = withExperiments({ "draft-one": `draft: true\n${DONE}`, live: DONE });
    // A build names the draft it left out; the dev site, which shows drafts, names none.
    expect([...draftSlugs(root, "experiment", false)]).toEqual(["draft-one"]);
    expect([...draftSlugs(root, "experiment", true)]).toEqual([]);
    const content = { records: new Map(), drafts: new Set(["lab/experiments/draft-one"]) };
    const built = readExperiments(root).filter((e) => e.slug !== "draft-one");
    expect(
      withPictures(built, content, draftSlugs(root, "experiment", false)).map((e) => e.slug),
    ).toEqual(built.map((e) => e.slug));
    expect(() => withPictures(built, content)).toThrow('no experiment "draft-one"');
  });

  test("a page's cover must be a picture its record has", () => {
    expect(lostCover).toThrow(ContentError);
    expect(lostCover).toThrow(/lab\/experiments\/x/);
  });
});

describe("readExperiments", { tags: ["sanity"] }, () => {
  test("none in the committed content", () => {
    expect(readExperiments("src/content")).toEqual([]);
  });

  test("none where there is no content folder", () => {
    expect(readExperiments(join(tempDir(), "nowhere"))).toEqual([]);
  });

  test("each folder's facts, top and rows, newest first", () => {
    const root = withExperiments({ "four-bit": DONE, sourdough: RUNNING });
    const [done, running] = readExperiments(root);
    expect(done).toMatchObject({
      slug: "four-bit",
      title: "Does 4-bit hold up?",
      summary: "Quantized Llama on long tasks.",
      date: "2026-11",
      year: 2026,
      status: "Done",
      tags: [],
      result: "Within **one point**.",
    });
    expect(done?.related).toHaveLength(2);
    expect(done?.layout.top?.layout).toBe("side");
    expect(done?.layout.sections.map((s) => s.title)).toEqual(["Numbers"]);
    expect(done?.layout.blocks).toHaveLength(2);
    expect(running).toMatchObject({
      slug: "sourdough",
      date: "2025",
      year: 2025,
      result: undefined,
    });
    expect(running?.related).toEqual([]);
  });

  test("a status site.yaml doesn't list fails with the file", () => {
    const root = withExperiments({ a: RUNNING.replace("Running", "Maybe") });
    expect(() => readExperiments(root)).toThrow(ContentError);
    expect(() => readExperiments(root)).toThrow(/lab\/experiments\/a\/page\.yaml/);
  });

  test("a draft is left out of a build", () => {
    const root = withExperiments({ a: `draft: true\n${RUNNING}`, b: DONE });
    expect(readExperiments(root).map((e) => e.slug)).toEqual(["b"]);
  });
});

describe("experimentItems", { tags: ["sanity"] }, () => {
  const ctx = pageContext("lab/experiments/");

  test("a small card each: its status and year over its title, filtered by status and tags", () => {
    const [item] = experimentItems(ctx, [
      experiment({ slug: "a", title: "A", year: 2025, tags: ["llm"], summary: "Sum" }),
    ]);
    expect(item?.card).toEqual({
      kind: "small",
      card: { href: "../../lab/experiments/a/", eye: "Done · 2025", title: "A" },
    });
    expect(item?.year).toBe(2025);
    expect(item?.facets).toEqual({ status: ["Done"], tag: ["llm"] });
    expect(item?.text).toBe("A Sum Q llm");
  });

  test("the committed content has none", () => {
    expect(experimentItems(ctx)).toEqual([]);
  });
});

describe("experimentChips and relatedCards", { tags: ["sanity"] }, () => {
  const ctx = pageContext("lab/experiments/x/");

  test("the chips: its status, then each tag", () => {
    expect(experimentChips(experiment({ tags: ["llm", "gpu"] }))).toEqual([
      { text: "Done", icon: "experiments" },
      { text: "llm" },
      { text: "gpu" },
    ]);
  });

  test("software, projects and other pages, each by its own title", () => {
    const cards = relatedCards(
      ctx,
      experiment({
        related: [
          "/professional/software/guidellm",
          "/lab/projects/coffee-table#plans",
          "/blog/2022-state-of-competitive-ml-the-downfall-of-tensorflow#intro",
          "/about",
          "/",
        ],
      }),
    );
    expect(cards.map((c) => c.eye)).toEqual(["Software", "Lab project", "Blog", "Home", "Home"]);
    expect(cards[0]?.href).toBe("../../../professional/software/#guidellm");
    // A part of a page with its own address stays named.
    expect(cards[1]?.href).toBe("../../../lab/projects/coffee-table/#plans");
    expect(cards[2]?.href).toBe(
      "../../../blog/2022-state-of-competitive-ml-the-downfall-of-tensorflow/#intro",
    );
    expect(cards[3]?.title).toBe("About");
    // Each one has a picture: a record's own, or an experiment drawing for any other page.
    expect(cards.every((c) => c.media.img ?? c.media.cover ?? c.media.logo)).toBeTruthy();
    expect(cards[3]?.media.cover).toMatch(/^ex-/);
  });

  test("an address that is no page fails with the experiment's file", () => {
    expect(() => relatedCards(ctx, experiment({ related: ["/lab/nowhere"] }))).toThrow(
      "facts.related: /lab/nowhere is no page of the site",
    );
  });
});
