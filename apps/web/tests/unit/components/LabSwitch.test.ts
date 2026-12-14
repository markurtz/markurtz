// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Lab's root tabs: Projects, Recipes and Experiments, each with its count, the current one marked.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";
import { recipes } from "../../../src/lib/content";
import { labProjects } from "../../../src/lib/items";

const t = useTranslations();

const tabs = async (path: string): Promise<HTMLAnchorElement[]> => {
  const nav = (await mountSample("LabSwitch.astro", {}, path)).querySelector("nav.root-tabs");
  expect(nav?.getAttribute("aria-label")).toBe(t("lab.switch"));
  return [...(nav?.querySelectorAll("a") ?? [])] as HTMLAnchorElement[];
};

describe("LabSwitch", { tags: ["sanity"] }, () => {
  test("links Lab's three lists, each with its count", async () => {
    const links = await tabs("lab/recipes/");
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "../../lab/projects/",
      "../../lab/recipes/",
      "../../lab/experiments/",
    ]);
    expect(links.map((a) => a.querySelector("i")?.textContent)).toEqual([
      String(labProjects().length),
      String(recipes.length),
      "0",
    ]);
    expect(links.map((a) => a.textContent?.replace(/\d+$/, "").trim())).toEqual([
      t("nav.projects"),
      t("nav.recipes"),
      t("nav.experiments"),
    ]);
  });

  test.each([
    ["lab/projects/", 0],
    ["lab/recipes/", 1],
    ["lab/experiments/", 2],
  ])("on %s only its own tab is the current page", async (path, at) => {
    const current = (await tabs(path)).map((a) => a.getAttribute("aria-current"));
    expect(current).toEqual([0, 1, 2].map((i) => (i === at ? "page" : null)));
  });

  test("off Lab's lists, no tab is current", async () => {
    expect((await tabs("lab/projects/couches/")).some((a) => a.hasAttribute("aria-current"))).toBe(
      false,
    );
  });
});
