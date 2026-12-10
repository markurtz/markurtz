// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A hub page's section cards (components map row 9): each with its art, its line and its count,
// with plurals filled, and Coming soon for an empty section.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../support/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();

describe("SubnavCards", { tags: ["sanity"] }, () => {
  const cards = [
    {
      name: "Builds",
      path: "workshop/builds/",
      icon: "hammer",
      art: "builds",
      desc: "Made.",
      count: "{n} project{s}",
    },
    {
      name: "Designs",
      path: "workshop/designs/",
      icon: "pen",
      desc: "Drawn.",
      count: "{a} plan{a:s}, {b} file{b:s}",
    },
    { name: "Code", path: "workshop/code/", icon: "code", desc: "Written." },
  ];
  const counts = {
    "workshop/builds/": 1,
    "workshop/designs/": { a: 2, b: 1 },
    "workshop/code/": 0,
  };

  test("each card links its section, with its art and its count", async () => {
    const list = (await mountSample("SubnavCards.astro", { cards, counts })).querySelector(
      "ul",
    ) as HTMLElement;
    const items = [...list.querySelectorAll("li")] as HTMLElement[];
    expect(items.map((li) => li.dataset["scHand"] ?? null)).toEqual(["builds", null, null]);
    expect(items.map((li) => li.querySelector(".sp-c")?.textContent?.trim())).toEqual([
      "1 project",
      "2 plans, 1 file",
      t("hub.soon"),
    ]);
    expect(items[0]?.querySelector("a")?.getAttribute("href")).toBe("../workshop/builds/");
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
        counts: { "workshop/builds/": 3 },
      })
    ).querySelector(".sp-c");
    expect(line?.textContent?.trim()).toBe("3 projects");
  });
});
