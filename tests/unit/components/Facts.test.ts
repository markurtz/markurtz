// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A detail page's fact list (components map row 7): rows with no value are left out.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../support/components";

describe("Facts", { tags: ["sanity"] }, () => {
  test("lists the rows that have a value", async () => {
    const dl = (await mountSample("Facts.astro")).querySelector("dl") as HTMLElement;
    expect(dl.className).toBe("facts");
    expect([...dl.querySelectorAll("dt")].map((d) => d.textContent)).toEqual(["Where", "When"]);
    expect(dl.querySelectorAll("dd")[1]?.textContent?.trim()).toBe("2024");
  });

  test("takes an extra class", async () => {
    expect((await mountSample("Facts.astro", { cls: "x" })).querySelector("dl")?.className).toBe(
      "facts x",
    );
  });
});
