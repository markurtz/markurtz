// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The jump bar (components map row 6): shown only with at least MIN_JUMPS stops.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();
import { MIN_JUMPS } from "../../../src/lib/list";

describe("JumpBar", { tags: ["sanity"] }, () => {
  test("links each stop by its id", async () => {
    const nav = (await mountSample("JumpBar.astro")).querySelector("nav") as HTMLElement;
    expect(nav.getAttribute("aria-label")).toBe("Jump to");
    expect(nav.querySelector(".tl-links-l")?.textContent).toBe(t("list.jump"));
    expect([...nav.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([
      "#y2024",
      "#y2023",
      "#y2022",
    ]);
  });

  test("is left out with fewer stops", async () => {
    const marks = Array.from({ length: MIN_JUMPS - 1 }, (_, i) => ({
      id: `m${i}`,
      label: `${i}`,
      at: 0,
    }));
    expect((await mountSample("JumpBar.astro", { marks })).querySelector("nav")).toBeNull();
  });
});
