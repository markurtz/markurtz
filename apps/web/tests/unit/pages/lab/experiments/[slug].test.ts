// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// An experiment's page: its details view with its status and tags as chips, then the question,
// what I tried and what happened (or that it still runs), its body rows and the pages it goes with.
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { useTranslations } from "../../../../../src/i18n/utils";
import type { Experiment } from "../../../../../src/lib/content/experiments";
import { buildExperiment } from "../../../../helpers/builders";

const t = useTranslations();

const FILE = "lab/experiments/[slug].astro";

const DONE: Experiment = buildExperiment({
  slug: "four-bit",
  title: "Does 4-bit hold up?",
  summary: "Quantized Llama on long tasks.",
  date: "2026-11",
  year: 2026,
  status: "Done",
  tags: ["llm"],
  question: "Does a 4-bit model lose more as the context grows?",
  setup: "Llama at FP16 and **4-bit**.",
  result: "Within one point.",
  related: ["/professional/software/guidellm", "/about"],
  layout: {
    flow: "written",
    sections: [{ id: "numbers", title: "Numbers" }],
    blocks: [
      { id: "words-b1", type: "text", text: "Next, a longer set." },
      { id: "numbers-b1", at: { end: "numbers" }, type: "text", text: "The gap opened." },
    ],
  },
});

const RUNNING: Experiment = {
  ...DONE,
  slug: "sourdough",
  title: "How wet can sourdough go?",
  date: "2025",
  year: 2025,
  status: "Running",
  tags: [],
  result: undefined,
  related: [],
  layout: { flow: "written", sections: [], blocks: [] },
};

/** The site's pages over these experiments in place of the committed content's none. */
const withExperiments = async (list: readonly Experiment[] = [DONE, RUNNING]) => {
  vi.resetModules();
  vi.doMock("../../../../../src/lib/content/experiments", async (load) => ({
    ...(await load<typeof import("../../../../../src/lib/content/experiments")>()),
    readExperiments: () => list,
  }));
  return import("../../../../helpers/pages");
};

/** The routes the committed content gives, read before the experiments are swapped in. */
let committed: unknown[] = [];

describe("lab/experiments/[slug].astro", { tags: ["sanity"] }, () => {
  // The site's content is read once for the file: reading it for each test is slow.
  let pages: Awaited<ReturnType<typeof withExperiments>>;
  beforeAll(async () => {
    const { routesOf } = await import("../../../../helpers/pages");
    committed = await routesOf(FILE);
    pages = await withExperiments();
  });
  afterAll(() => {
    vi.doUnmock("../../../../../src/lib/content/experiments");
    vi.resetModules();
  });

  test("one page per experiment; none in the committed content", async () => {
    expect(committed).toEqual([]);
    expect((await pages.routesOf(FILE)).map((r) => r.params["slug"])).toEqual([
      "four-bit",
      "sourdough",
    ]);
  });

  test("its title, date, chips and Share, then the question, setup, result and rows", async () => {
    const { doc } = await pages.renderRoute(FILE, { slug: "four-bit" });
    expect(doc.querySelector("h1")?.textContent).toContain(DONE.title);
    expect(doc.querySelector("main")?.textContent).toContain("November 2026");
    expect([...doc.querySelectorAll(".chip")].map((c) => c.textContent?.trim())).toEqual([
      "Done",
      "llm",
    ]);
    expect(doc.querySelector("[data-share], .share")).not.toBeNull();
    const words = doc.querySelector(".dv-after .prose") as HTMLElement;
    expect([...words.querySelectorAll("h2")].map((h) => h.textContent?.trim())).toEqual([
      t("experiment.question"),
      t("experiment.setup"),
      t("experiment.result"),
      "Numbers",
    ]);
    expect(words.querySelector("strong")?.textContent).toBe("4-bit");
    expect(words.textContent).toContain("Within one point.");
    expect(words.textContent).toContain("Next, a longer set.");
    expect(words.textContent).toContain("The gap opened.");
  });

  test("the pages it goes with, each by its own title, as picture cards", async () => {
    const { doc } = await pages.renderRoute(FILE, { slug: "four-bit" });
    const related = doc.querySelector('[aria-labelledby="related-h"]') as HTMLElement;
    expect(related.querySelector("h2")?.textContent?.trim()).toBe(t("experiment.related"));
    expect([...related.querySelectorAll(".hm-t a")].map((a) => a.getAttribute("href"))).toEqual([
      "../../../professional/software/#guidellm",
      "../../../about/",
    ]);
  });

  test("one still running says so, and has no Goes with", async () => {
    const { doc } = await pages.renderRoute(FILE, { slug: "sourdough" });
    expect(doc.querySelector(".dv-after .prose")?.textContent).toContain(t("experiment.running"));
    expect(doc.querySelector('[aria-labelledby="related-h"]')).toBeNull();
  });
});
