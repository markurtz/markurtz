// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A hub page's section cards: each with its line and its count,
// with plurals filled, and Coming soon for an empty section.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();

describe("SubnavCards", { tags: ["sanity"] }, () => {
  const cards = [
    {
      name: "Software",
      path: "professional/software/",
      icon: "code",
      desc: "Made.",
      count: "{n} project{s}",
    },
    {
      name: "Research",
      path: "professional/research/",
      icon: "file",
      desc: "Drawn.",
      count: "{a} plan{a:s}, {b} file{b:s}",
    },
    { name: "Speaking", path: "professional/speaking/", icon: "mic", desc: "Said." },
  ];
  const counts = {
    "professional/software/": 1,
    "professional/research/": { a: 2, b: 1 },
    "professional/speaking/": 0,
  };

  test("each card links its section, with its count and no art of its own", async () => {
    const list = (await mountSample("SubnavCards.astro", { cards, counts })).querySelector(
      "ul",
    ) as HTMLElement;
    const items = [...list.querySelectorAll("li")] as HTMLElement[];
    expect(list.querySelectorAll("[data-sc-hand], [data-page-art]")).toHaveLength(0);
    expect(items.map((li) => li.querySelector(".sp-c")?.textContent?.trim())).toEqual([
      "1 project",
      "2 plans, 1 file",
      t("hub.soon"),
    ]);
    expect(items[0]?.querySelector("a")?.getAttribute("href")).toBe("../professional/software/");
  });

  test("a card with no count gets an empty line, and the real cards render", async () => {
    const one = (
      await mountSample("SubnavCards.astro", { cards: [cards[2]], counts: {} })
    ).querySelector(".sp-c");
    expect(one?.textContent?.trim()).toBe("");
    expect((await mountSample("SubnavCards.astro")).querySelectorAll("li").length).toBeGreaterThan(
      0,
    );
  });

  test("a plural count of several fills the s", async () => {
    const line = (
      await mountSample("SubnavCards.astro", {
        cards: [cards[0]],
        counts: { "professional/software/": 3 },
      })
    ).querySelector(".sp-c");
    expect(line?.textContent?.trim()).toBe("3 projects");
  });
});
