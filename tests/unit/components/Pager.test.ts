// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Previous and next at the foot of a detail page; a missing side keeps its place.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../support/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();

describe("Pager", { tags: ["sanity"] }, () => {
  test("links both sides relatively", async () => {
    const nav = (await mountSample("Pager.astro", {}, "studio/a/2/")).querySelector(
      "nav",
    ) as HTMLElement;
    expect(nav.getAttribute("aria-label")).toBe(t("pager.name"));
    expect([...nav.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([
      "../../../1/",
      "../../../3/",
    ]);
  });

  test.each([
    [{ prev: null }, "pager-link pager-link--next"],
    [{ next: null }, "pager-link"],
  ])("%o keeps an empty place", async (props, cls) => {
    const nav = (await mountSample("Pager.astro", props)).querySelector("nav") as HTMLElement;
    expect(nav.children).toHaveLength(2);
    expect(nav.querySelectorAll("a")).toHaveLength(1);
    expect(nav.querySelector("a")?.className).toBe(cls);
  });
});
