// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Where a piece of work was done: a small chip naming the role, linking to its card on
// Professional, above the card's own link. Work on my own has none.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";

const chip = async (org: string | undefined): Promise<HTMLElement> =>
  mountSample("RoleChip.astro", { org }, "professional/software/");

describe("RoleChip", { tags: ["sanity"] }, () => {
  test("a role's chip names it and links to its card on Professional", async () => {
    const a = (await chip("neural-magic")).querySelector("a.chip.chip--role");
    expect(a?.textContent?.trim()).toBe("Neural Magic");
    expect(a?.getAttribute("href")).toBe("../../professional/#neural-magic");
  });

  test("work on my own, or with no role, has no chip", async () => {
    expect((await chip("personal")).querySelector(".chip")).toBeNull();
    expect((await chip(undefined)).querySelector(".chip")).toBeNull();
  });
});
