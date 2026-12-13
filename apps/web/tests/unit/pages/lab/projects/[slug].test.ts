// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A Lab project's page: one per project, its build first with its plans below, and missing facts
// hidden.
import { describe, expect, test } from "vitest";
import { render, renderRoute, routesOf, type Route } from "../../../../helpers/pages";
import { useTranslations } from "../../../../../src/i18n/utils";
import type { Project } from "../../../../../src/lib/content";
import { labProjects } from "../../../../../src/lib/items";

const t = useTranslations();

const FILE = "lab/projects/[slug].astro";

describe("lab/projects/[slug].astro", { tags: ["sanity"] }, () => {
  test("every project has one page", async () => {
    const slugs = (await routesOf(FILE)).map((r) => r.params["slug"]);
    expect(slugs).toEqual(labProjects().map((w) => w.slug));
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  test("a project with a build and a design shows both on its page", async () => {
    const { doc, body } = await renderRoute(FILE, { slug: "kitchen-table" });
    const heads = [...doc.querySelectorAll(".prose h2")].map((h) => h.textContent);
    expect(heads[0]).toBe(t("lab.about.builds"));
    expect(body).toContain(t("lab.plansSoon"));
    expect(body).not.toContain("workshop/");
  });

  test("its trail leads back to Projects", async () => {
    const { doc } = await renderRoute(FILE, { slug: "kitchen-table" });
    expect(doc.querySelector("h1 a.ph-up")?.getAttribute("href")).toBe("../../../lab/projects/");
  });

  test("missing project facts are hidden", async () => {
    const { body } = await renderRoute(FILE, { slug: "couches" });
    expect(body).not.toContain(`>${t("fact.materials")}<`);
    expect(body).not.toContain(`>${t("fact.cost")}<`);
  });

  test("held marks in a project's text show as markers", async () => {
    const route = (await routesOf(FILE)).find((r) => r.params["slug"] === "couches") as Route;
    const { w } = route.props as { w: Project };
    const { doc } = await render({ ...route, props: { w: { ...w, text: "Made of ⟦oak⟧." } } });
    expect(doc.querySelector(".prose .tbd")?.textContent).toBe("oak");
  });
});
