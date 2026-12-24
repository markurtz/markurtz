// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Lab's experiments: read from their folders by the experiment kind, as list items, and what their
// pages show beside their words.
// @vitest-environment node
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { readExperiments, type Experiment } from "../../../src/lib/content/experiments";
import { ContentError } from "../../../src/lib/content/load";
import { experimentChips, relatedCards } from "../../../src/lib/experiments";
import { pageContext } from "../../../src/lib/html";
import { experimentItems } from "../../../src/lib/items";
import { tempDir } from "@markurtz/testing/fs";

/** A copy of src/content/ with these experiments, by slug, each its page.yaml. */
const withExperiments = (pages: Record<string, string>): string => {
  const root = tempDir();
  cpSync("src/content", root, { recursive: true });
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
          "/lab/projects/coffee-table",
          "/blog/2022-state-of-competitive-ml-the-downfall-of-tensorflow#intro",
          "/about",
          "/",
        ],
      }),
    );
    expect(cards.map((c) => c.eye)).toEqual(["Software", "Lab project", "Blog", "Home", "Home"]);
    expect(cards[0]?.href).toBe("../../../professional/software/#guidellm");
    expect(cards[2]?.href).toBe(
      "../../../blog/2022-state-of-competitive-ml-the-downfall-of-tensorflow/#intro",
    );
    expect(cards[3]?.title).toBe("About");
    // Each one has a picture: a record's own, or an experiment drawing for any other page.
    expect(cards.every((c) => c.media.img ?? c.media.cover)).toBeTruthy();
    expect(cards[3]?.media.cover).toMatch(/^ex-/);
  });

  test("an address that is no page fails with the experiment's file", () => {
    expect(() => relatedCards(ctx, experiment({ related: ["/lab/nowhere"] }))).toThrow(
      "facts.related: /lab/nowhere is no page of the site",
    );
  });
});
