// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Home: the Person data, the stats, the featured cards and the rows of work.
import { afterEach, describe, expect, test, vi } from "vitest";
import { renderRoute } from "../../helpers/pages";

const FILE = "index.astro";

/** Whether each drawn section of cards is tinted, top to bottom. */
const tints = (doc: Document): boolean[] =>
  [...doc.querySelectorAll("main section.section")].map((s) =>
    s.classList.contains("section--tint"),
  );

describe("index.astro", { tags: ["sanity"] }, () => {
  test("is the website page with Person data, and shows its rows", async () => {
    const { head, doc } = await renderRoute(FILE);
    expect(head).toContain('<meta property="og:type" content="website">');
    expect(head).toContain('"@type":"Person"');
    expect(doc.querySelectorAll(".hm-row").length).toBeGreaterThan(2);
    expect(doc.querySelectorAll(".hm-c").length).toBeGreaterThan(8);
  });

  test("each door says Explore", async () => {
    const { doc } = await renderRoute(FILE);
    const doors = [...doc.querySelectorAll(".door-go")].map((d) => d.textContent?.trim());
    expect(doors.length).toBeGreaterThan(0);
    expect(doors.every((d) => d === "Explore")).toBe(true);
  });

  test("the Studio row shows Home's three picks, the one with photos first", async () => {
    const { doc } = await renderRoute(FILE);
    const row = doc.querySelector("#captured-on-the-road-h")?.closest("section") as HTMLElement;
    expect(
      [...row.querySelectorAll(".hm-row a[href^='studio/']")].map((a) => a.getAttribute("href")),
    ).toEqual([
      "studio/albums/antarctica/",
      "studio/albums/eclipse-cruise-2026/",
      "studio/albums/egypt-2026/",
    ]);
  });

  describe("the tinted bands", () => {
    afterEach(() => {
      vi.doUnmock("../../../src/lib/cards");
      vi.resetModules();
    });

    test("every second section drawn is tinted, also when a row with no cards is skipped", async () => {
      const whole = tints((await renderRoute(FILE)).doc);
      // One kind's picks are all drafts a build skips: its row isn't drawn.
      vi.resetModules();
      vi.doMock("../../../src/lib/cards", async (actual) => {
        const cards = await actual<typeof import("../../../src/lib/cards")>();
        return {
          ...cards,
          homePicks: (...args: Parameters<typeof cards.homePicks>) =>
            args[0] === "software" ? [] : cards.homePicks(...args),
        };
      });
      const { doc } = await renderRoute(FILE);
      const skipped = tints(doc);
      expect(skipped).toHaveLength(whole.length - 1);
      expect(skipped).toEqual(whole.slice(0, -1));
      expect(skipped.some((tint, i) => i > 0 && tint && skipped[i - 1])).toBe(false);
    });
  });
});
