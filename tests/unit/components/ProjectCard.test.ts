// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// A Workshop project card (components map row 7): its photo or the grid art, its badge, its page.
import { describe, expect, test } from "vitest";
import { mountSample } from "../../helpers/components";
import { useTranslations } from "../../../src/i18n/utils";

const t = useTranslations();
import { buildProject } from "../../helpers/builders";

describe("ProjectCard", { tags: ["sanity"] }, () => {
  test("a project with no photo shows the grid art and its section line", async () => {
    const c = (await mountSample("ProjectCard.astro", { project: buildProject() })).querySelector(
      "article",
    ) as HTMLElement;
    expect(c.id).toBe("a-project");
    expect(c.querySelector(".grid-art")?.getAttribute("aria-label")).toBe(t("art.grid"));
    expect(c.querySelector("a")?.getAttribute("href")).toBe("workshop/builds/a-project/");
    expect(c.querySelector(".tile-badge")).toBeNull();
  });

  test("a project with a photo and a badge shows both, and can leave out its id", async () => {
    const c = (
      await mountSample("ProjectCard.astro", {
        project: buildProject({ img: "studio/antarctica/01", badge: "New" }),
        withId: false,
      })
    ).querySelector("article") as HTMLElement;
    expect(c.querySelector(".gc-main img")).not.toBeNull();
    expect(c.querySelector(".tile-badge")?.textContent).toBe("New");
    expect(c.hasAttribute("id")).toBe(false);
  });
});
