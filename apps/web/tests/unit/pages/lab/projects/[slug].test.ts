// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A Lab project's page: one per project, its build first with its plans below, and missing facts
// hidden. A project whose .build file says how to make it adds the facts strip and the Make it
// block (materials, tools, print settings, steps, cut list and files) with its HowTo data; one with
// only a story stays as it was.
import { describe, expect, test } from "vitest";
import { render, renderRoute, routesOf, type Route } from "../../../../helpers/pages";
import { useTranslations } from "../../../../../src/i18n/utils";
import type { Project } from "../../../../../src/lib/content";
import { labProjects } from "../../../../../src/lib/items";
import { siteConfig } from "../../../../../src/site.config";
import { buildMake } from "../../../../helpers/builders";

const t = useTranslations();

const FILE = "lab/projects/[slug].astro";

/** A project's page with its make replaced. */
const withMake = async (slug: string, make: Partial<Project["make"]>) => {
  const route = (await routesOf(FILE)).find((r) => r.params["slug"] === slug) as Route;
  const { w } = route.props as { w: Project };
  return render({ ...route, props: { w: { ...w, make: buildMake(make) } } });
};

const texts = (doc: Document, selector: string): string[] =>
  [...doc.querySelectorAll(selector)].map((e) => e.textContent?.replace(/\s+/g, " ").trim() ?? "");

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
    expect(body).not.toContain(`>${t("fact.tools")}<`);
  });

  test("held marks in a project's text show as markers", async () => {
    const route = (await routesOf(FILE)).find((r) => r.params["slug"] === "couches") as Route;
    const { w } = route.props as { w: Project };
    const { doc } = await render({ ...route, props: { w: { ...w, text: "Made of ⟦oak⟧." } } });
    expect(doc.querySelector(".prose .tbd")?.textContent).toBe("oak");
  });
});

describe("a project with only a story", { tags: ["sanity"] }, () => {
  test("keeps its materials and tools in its facts, as written, with no Make it block", async () => {
    const { doc } = await renderRoute(FILE, { slug: "entertainment-center" });
    const facts = Object.fromEntries(
      [...doc.querySelectorAll(".detail-side .facts div")].map((d) => [
        d.querySelector("dt")?.textContent,
        d.querySelector("dd")?.textContent?.trim(),
      ]),
    );
    expect(facts[t("fact.materials")]).toBe("SPF lumber, refinished; plywood; angled metal bars");
    expect(facts[t("fact.tools")]).toBe("Ryobi circular saw, table saw, drill and sander");
    expect(doc.querySelector(".pj-make")).toBeNull();
    expect(doc.querySelector(".pj-facts")).toBeNull();
    expect(doc.querySelector('script[type="application/ld+json"]')).toBeNull();
  });
});

describe("the sample project", { tags: ["sanity"] }, () => {
  test("shows its facts strip", async () => {
    const { doc } = await renderRoute(FILE, { slug: "pegboard-holders" });
    expect(texts(doc, ".pj-facts dt")).toEqual([
      t("project.craft"),
      t("project.difficulty"),
      t("project.makes"),
      t("project.time"),
      t("project.cost"),
      t("project.size"),
    ]);
    expect(texts(doc, ".pj-facts dd")).toEqual([
      t("project.craft.mixed"),
      t("project.level.beginner"),
      "1 set (12 holders)",
      "1 day",
      "$35",
      "600 mm × 60 mm × 400 mm",
    ]);
    expect(doc.querySelector("[data-pj-makes]")?.getAttribute("data-pj-makes")).toBe(
      "1 set (12 holders)",
    );
  });

  test("shows its materials, tools and print settings, with the aids hidden until scripts run", async () => {
    const { doc } = await renderRoute(FILE, { slug: "pegboard-holders" });
    expect(doc.querySelector<HTMLElement>("[data-pj-aids]")?.hidden).toBe(true);
    expect(doc.querySelector('[data-pj-units="metric"]')?.getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(texts(doc, ".pj-make .rc-list li")).toEqual([
      "180 g PETG filament",
      "0.24 m² plywood",
      "1.2 m pine board",
      "30 ml wood glue",
      "8 wood screws",
    ]);
    expect(texts(doc, ".pj-tools")).toEqual(["3D printer · miter saw · drill · 5 mm drill bit"]);
    expect(texts(doc, ".pj-print dt")).toContain(t("project.filament"));
    expect(doc.querySelector("[data-pj-filament]")?.textContent).toBe("180 g");
  });

  test("shows its steps in sections, with tips and timers", async () => {
    const { doc } = await renderRoute(FILE, { slug: "pegboard-holders" });
    expect(texts(doc, ".rc-steps .rc-part")).toEqual(["Print", "Panel", "Finish"]);
    expect(texts(doc, ".rc-step .rc-n")).toEqual(["1", "2", "3", "4", "5"]);
    expect(texts(doc, ".pj-tip")[0]).toMatch(/^Tip: Turn on "slow down for overhangs"/);
    expect(texts(doc, ".pj-timer")).toEqual(["3 hr", "2 hr 42 min", "1 hr"]);
    expect(texts(doc, ".rc-step")[0]).toBe(
      "1Load PETG filament180 g and print plate 1 on the 3D printer. Wait 3 hr.",
    );
  });

  test("shows its cut list with a note column, and its files unlinked", async () => {
    const { doc } = await renderRoute(FILE, { slug: "pegboard-holders" });
    expect(texts(doc, ".pj-table thead th")).toHaveLength(7);
    expect(
      [...doc.querySelectorAll(".pj-table tbody tr")].map((tr) =>
        [...tr.querySelectorAll("th, td")].map((c) => c.textContent?.trim()),
      ),
    ).toEqual([
      ["panel", "1", "600 mm", "400 mm", "6 mm", "plywood", ""],
      ["cleat", "2", "600 mm", "45 mm", "18 mm", "pine", "45° bevel on one edge"],
    ]);
    expect(doc.querySelector<HTMLElement>("[data-pj-copy]")?.hidden).toBe(true);
    // A sample's files aren't there, so they are named, never linked.
    expect(doc.querySelector(".pj-make a[download]")).toBeNull();
    expect(texts(doc, ".pj-name")).toEqual([
      "pegboard-holder.step",
      "pegboard-holders.3mf",
      "pegboard-holder.scad",
      "pegboard-holders-cutlist.csv",
    ]);
  });

  test("shows its files by role, each with its format and the license for its role", async () => {
    const { doc } = await renderRoute(FILE, { slug: "pegboard-holders" });
    const roles = texts(doc, ".pj-role-h");
    expect([...doc.querySelectorAll(".pj-role-h")].map((h) => h.firstChild?.textContent)).toEqual([
      t("project.role.model"),
      t("project.role.print"),
      t("project.role.source"),
      t("project.role.cutlist"),
    ]);
    expect(roles[0]).toContain(siteConfig.lab.license.hardware);
    expect(roles[3]).toContain(siteConfig.lab.license.docs);
    expect(texts(doc, ".pj-chip")).toEqual(["STEP", "3MF", "SCAD", "CSV"]);
    expect(texts(doc, ".pj-list .muted")[1]).toBe("Bambu Studio · both plates with settings");
  });

  test("carries its HowTo data", async () => {
    const { doc } = await renderRoute(FILE, { slug: "pegboard-holders" });
    const ld = JSON.parse(
      doc.querySelector('script[type="application/ld+json"]')?.textContent ?? "{}",
    ) as Record<string, unknown>;
    expect(ld["@type"]).toBe("HowTo");
    expect((ld["step"] as unknown[]).length).toBe(3);
  });
});

describe("a project's Make it block", { tags: ["sanity"] }, () => {
  test("with files alone shows them, a size and a file's own license, and no aids", async () => {
    const { doc } = await withMake("couches", {
      files: [
        {
          role: "plans",
          file: "plans.pdf",
          path: "lab/projects/couches/plans.pdf",
          format: "PDF",
          mime: "application/pdf",
          label: "Plans, 6 pages",
          license: "CC0-1.0",
          bytes: 2_400_000,
        },
      ],
    });
    expect(doc.querySelector(".pj-make")).not.toBeNull();
    expect(doc.querySelector("[data-pj-aids]")).toBeNull();
    expect(doc.querySelector(".pj-grid")).toBeNull();
    expect(texts(doc, ".pj-list a")).toEqual(["Plans, 6 pages"]);
    expect(texts(doc, ".pj-list .muted")).toEqual([`2.4 MB · ${t("project.license")}: CC0-1.0`]);
  });

  test("with a cut list and no notes or CSV file shows six columns and no download", async () => {
    const { doc } = await withMake("couches", {
      units: "imperial",
      cuts: [
        {
          part: "leg",
          count: 4,
          length: "17 in",
          width: "2 in",
          thickness: "2 in",
          material: "oak",
        },
      ],
      dims: { length: "48 in" },
    });
    expect(texts(doc, ".pj-table thead th")).toHaveLength(6);
    expect(doc.querySelector(".pj-head a")).toBeNull();
    expect(doc.querySelector('[data-pj-units="imperial"]')?.getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(texts(doc, ".pj-facts dd")).toEqual(["48 in"]);
  });

  test("links its cut list's CSV file beside the table", async () => {
    const { doc } = await withMake("couches", {
      cuts: [
        {
          part: "leg",
          count: 4,
          length: "17 in",
          width: "2 in",
          thickness: "2 in",
          material: "oak",
        },
      ],
      files: [
        {
          role: "cutlist",
          file: "cuts.csv",
          path: "lab/projects/couches/cuts.csv",
          format: "CSV",
          mime: "text/csv",
          license: "CC-BY-4.0",
        },
      ],
    });
    expect(doc.querySelector(".pj-head a[download]")?.getAttribute("href")).toBe(
      "../../../lab/projects/couches/cuts.csv",
    );
  });

  test("with print settings shows only the ones it has", async () => {
    const { doc } = await withMake("couches", { print: { printer: "P1S" } });
    expect(texts(doc, ".pj-print dt")).toEqual([t("project.printer")]);
  });

  test("shows a material's words, note and an unnamed step", async () => {
    const { doc } = await withMake("couches", {
      materials: [
        { name: "felt", words: "some", note: "for the feet", optional: true },
        {
          name: "oak",
          amount: { from: 2, to: 3, unit: "board feet", fixed: true },
          optional: false,
        },
      ],
      sections: [
        {
          items: [
            {
              kind: "step",
              n: 1,
              parts: [
                { kind: "material", index: 0 },
                { kind: "material", index: 1 },
                { kind: "timer", amount: { from: 10, to: 15, unit: "min" } },
              ],
            },
          ],
        },
      ],
    });
    expect(texts(doc, ".rc-list li")).toEqual([
      "some felt, for the feet (optional)",
      "2–3 board feet oak",
    ]);
    expect(doc.querySelector(".rc-part")).toBeNull();
    expect(doc.querySelector(".rc-step .pj-amt")?.hasAttribute("data-fixed")).toBe(true);
    expect(doc.querySelector(".pj-timer")?.getAttribute("data-to")).toBe("15");
  });
});
