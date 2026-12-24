// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Roles or schools as a timeline: a rail by start year, a current role
// marked Now, titles with their own dates, bullets, what was built there as chips, and one line of
// counts of a role's software, papers, patents, talks and posts, each linking to its list.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();
import { content } from "../../../src/lib/content";

const roles = async (list: unknown = content.roles): Promise<HTMLElement> =>
  mountSample("RoleTimeline.astro", { list }, "professional/");

type Work = { readonly org: string; readonly kind?: string };
/** How many of a list pass a test. */
const count = (f: (x: Work) => boolean, list: readonly Work[]): number => list.filter(f).length;
/** Whether a piece of work was done at Neural Magic. */
const mine = (x: Work): boolean => x.org === "neural-magic";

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

  test("a role counts its software, papers, patents, talks and posts, each filtered to it", async () => {
    const body = await roles();
    const nm = body.querySelector("section#neural-magic");
    const links = [...(nm?.querySelectorAll<HTMLAnchorElement>(".built-all a") ?? [])];
    const words = links.map((a) => a.textContent?.trim() ?? "");
    expect(words[0]).toBe(`${count(mine, content.software)} projects`);
    expect(words).toContain(
      `${count((p) => mine(p) && p.kind === "Patent", content.research)} patents`,
    );
    expect(words).toContain(`${count(mine, content.talks)} talks`);
    expect(words.at(-1)).toMatch(/^\d+ posts?$/);
    for (const a of links) expect(a.getAttribute("href")).toMatch(/\?role=neural-magic(&|$)/);
    expect(links.find((a) => a.textContent?.includes("patent"))?.getAttribute("href")).toMatch(
      /&kind=patent$/,
    );
  });

  test("a kind with nothing in a role has no count", async () => {
    const body = await roles();
    const words = [...body.querySelectorAll("section#aisle411 .built-all a")].map((a) =>
      a.textContent?.trim(),
    );
    expect(words).toEqual(["2 projects"]);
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
    expect(washu?.querySelector(".built-all a")?.getAttribute("href")).toMatch(/\?role=washu&/);
    expect(body.querySelector("section#fontbonne .built")).toBeNull();
  });
});
