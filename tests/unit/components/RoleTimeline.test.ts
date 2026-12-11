// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Roles or schools as a timeline (components map row 9): a jump bar by start year, a current role
// marked Now, titles with their own dates, bullets, and a role's highlights as compact cards.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();
import { content } from "../../../src/lib/content";

const roles = async (list: unknown = content.roles): Promise<HTMLElement> =>
  mountSample("RoleTimeline.astro", { list }, "professional/");

describe("RoleTimeline", { tags: ["sanity"] }, () => {
  test("the roles get a jump bar and a rail each, by start year", async () => {
    const body = await roles();
    expect(body.querySelector(".tl-row--solo nav")?.getAttribute("aria-label")).toBe("All roles");
    expect(body.querySelectorAll(".roles > section.rail")).toHaveLength(content.roles.length);
  });

  test("a current role is marked Now, with titles, bullets and highlights", async () => {
    const body = await roles();
    expect(body.querySelectorAll(".status--active").length).toBeGreaterThan(0);
    expect(body.querySelector(".status--active")?.textContent).toBe(t("role.now"));
    expect(body.querySelectorAll(".tl-titles li span").length).toBeGreaterThan(0);
    expect(body.querySelectorAll(".tl-bullets li").length).toBeGreaterThan(0);
    expect(body.querySelector(".built-h")?.textContent).toBe(t("role.built"));
    expect(body.querySelectorAll(".built .cp").length).toBeGreaterThan(0);
  });

  test("schools have no bullets or highlights, and two have no jump bar", async () => {
    const body = await roles(content.education);
    expect(body.querySelector(".tl-row")).toBeNull();
    expect(body.querySelector(".tl-bullets")).toBeNull();
    expect(body.querySelector(".built")).toBeNull();
    expect([...body.querySelectorAll("section.rail")].map((s) => s.id).toSorted()).toEqual([
      "fontbonne-university",
      "washington-university-in-st-louis",
    ]);
  });

  test("roles starting the same year share one stop", async () => {
    const [a, b, c] = content.roles;
    const body = await roles([a, { ...b, when: a?.when }, c, { ...c, id: "again" }]);
    expect(body.querySelectorAll("nav.jump a")).toHaveLength(0);
  });
});
