// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Lab's Experiments: the tab band, then the shared empty state where the list will go.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../../helpers/pages";
import { useTranslations } from "../../../../../src/i18n/utils";

const t = useTranslations();

const FILE = "lab/experiments/index.astro";

describe("lab/experiments/index.astro", { tags: ["sanity"] }, () => {
  test("shows the tab band with Experiments current, and no list or filters", async () => {
    const { doc } = await renderRoute(FILE);
    const tabs = doc.querySelector("nav.tab-band") as HTMLElement;
    expect(tabs.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe(
      "../../lab/experiments/",
    );
    expect(doc.querySelector("[data-list], .seg, .toolbar")).toBeNull();
  });

  test("says there are none yet, with a way to Projects, and no toolkit button", async () => {
    const { doc, body } = await renderRoute(FILE);
    const box = doc.querySelector("main .empty-state") as HTMLElement;
    expect(box.querySelector(".empty-state-h")?.textContent).toBe(t("lab.empty"));
    const a = box.querySelector("a");
    expect(a?.getAttribute("href")).toBe("../../lab/projects/");
    expect(a?.textContent?.trim()).toBe(t("lab.emptyLink"));
    expect(doc.querySelector(".actions")).toBeNull();
    expect(body).not.toContain("See my toolkit");
  });

  test("stays out of search engines until it has an experiment", async () => {
    const { head } = await renderRoute(FILE);
    expect(head).toMatch(/<meta name="robots" content="noindex/);
  });
});

describe("lab/experiments/index.astro with experiments", { tags: ["sanity"] }, () => {
  test("lists each as a small card under its year, filtered by status, and is found", async () => {
    const { vi, onTestFinished } = await import("vitest");
    vi.resetModules();
    vi.doMock("../../../../../src/lib/content/experiments", async (load) => ({
      ...(await load<typeof import("../../../../../src/lib/content/experiments")>()),
      readExperiments: () => [
        {
          slug: "four-bit",
          title: "Does 4-bit hold up?",
          date: "2026-11",
          year: 2026,
          status: "Done",
          tags: [],
          question: "Q",
          setup: "S",
          related: [],
          layout: { flow: "written", sections: [], blocks: [] },
        },
      ],
    }));
    onTestFinished(() => {
      vi.doUnmock("../../../../../src/lib/content/experiments");
      vi.resetModules();
    });
    const pages = await import("../../../../helpers/pages");
    const { doc, head } = await pages.renderRoute(FILE);
    expect(doc.querySelector("main .empty-state:not([hidden])")).toBeNull();
    const card = doc.querySelector("[data-list] .sc") as HTMLElement;
    expect(card.querySelector(".eyebrow")?.textContent?.trim()).toBe("Done · 2026");
    expect(card.querySelector("a")?.getAttribute("href")).toBe("../../lab/experiments/four-bit/");
    expect(head).not.toMatch(/<meta name="robots" content="noindex/);
  });
});
