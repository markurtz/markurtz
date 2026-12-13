// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Lab's Experiments: the root tabs, then the shared empty state where the list will go.
import { describe, expect, test } from "vitest";
import { renderRoute } from "../../../../helpers/pages";
import { useTranslations } from "../../../../../src/i18n/utils";

const t = useTranslations();

const FILE = "lab/experiments/index.astro";

describe("lab/experiments/index.astro", { tags: ["sanity"] }, () => {
  test("shows the root tabs with Experiments current, and no list or filters", async () => {
    const { doc } = await renderRoute(FILE);
    const tabs = doc.querySelector("nav.root-tabs") as HTMLElement;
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
