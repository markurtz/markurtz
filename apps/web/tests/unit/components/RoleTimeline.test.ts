// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Roles or schools as a timeline: a rail by start year, a current role
// marked Now, titles with their own dates, bullets, what was built there as chips, and links to
// all of a role's software, research and talks.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();
import { content } from "../../../src/lib/content";

const roles = async (list: unknown = content.roles): Promise<HTMLElement> =>
  mountSample("RoleTimeline.astro", { list }, "professional/");

describe("RoleTimeline", { tags: ["sanity"] }, () => {
  test("the roles get a rail each, by start year, and no jump bar of their own", async () => {
    const body = await roles();
    expect(body.querySelector("nav.jump")).toBeNull();
    expect(body.querySelector(".roles > section.rail .rail-y")?.textContent?.trim()).toMatch(
      /^\d{4}$/,
    );
    expect(body.querySelectorAll(".roles > section.rail")).toHaveLength(content.roles.length);
  });

  test("a current role is marked Now, with titles, bullets and highlights", async () => {
    const body = await roles();
    expect(body.querySelectorAll(".status--active").length).toBeGreaterThan(0);
    expect(body.querySelector(".status--active")?.textContent).toBe(t("role.now"));
    expect(body.querySelectorAll(".tl-titles li span").length).toBeGreaterThan(0);
    expect(body.querySelectorAll(".tl-bullets li").length).toBeGreaterThan(0);
    expect(body.querySelector(".built-h")?.textContent).toBe(t("role.built"));
    const chips = [...body.querySelectorAll<HTMLAnchorElement>(".built-chips a.chip")];
    expect(chips.length).toBeGreaterThan(0);
    expect(chips.every((a) => a.querySelector(".chip-pic") !== null)).toBe(true);
  });

  test("a role links to all its software, research and talks, filtered to the role", async () => {
    const body = await roles();
    const links = [...body.querySelectorAll<HTMLAnchorElement>(".built-all a")];
    expect(links.map((a) => a.textContent?.trim())).toEqual(
      expect.arrayContaining([t("role.allSoftware"), t("role.allResearch"), t("role.allTalks")]),
    );
    const id = links[0]?.closest("section.rail")?.id ?? "";
    expect(links[0]?.getAttribute("href")).toMatch(new RegExp(`\\?role=${id}$`));
  });

  test("schools have no bullets, and show what was made there like roles", async () => {
    const body = await roles(content.education);
    expect(body.querySelector(".tl-bullets")).toBeNull();
    expect([...body.querySelectorAll("section.rail")].map((s) => s.id).toSorted()).toEqual([
      "fontbonne",
      "washu",
    ]);
    const washu = body.querySelector("section#washu");
    const chips = [...(washu?.querySelectorAll<HTMLAnchorElement>(".built-chips a.chip") ?? [])];
    expect(chips.map((a) => a.getAttribute("href"))).toEqual(
      expect.arrayContaining([expect.stringContaining("lab/projects/morphing-wing-glider/")]),
    );
    expect(washu?.querySelector(".built-all a")?.getAttribute("href")).toMatch(/\?role=washu$/);
    expect(body.querySelector("section#fontbonne .built")).toBeNull();
  });
});
