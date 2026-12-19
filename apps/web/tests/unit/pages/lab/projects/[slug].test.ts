// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A Lab project's page: one per project, its details view with chips, then its parts as tabs
// (Overview with its words from its Markdown file, Guide, Downloads), each only when it has
// something.
import { describe, expect, test } from "vitest";
import { getCollection } from "../../../../helpers/astro-content";
import { buildRecord, buildRecordFile } from "../../../../helpers/builders";
import { withCollections, withRecords } from "../../../../helpers/content";
import { renderRoute, routesOf } from "../../../../helpers/pages";
import { useTranslations } from "../../../../../src/i18n/utils";
import { labProjects } from "../../../../../src/lib/content";

/** A project file's entry, as the collection gives it. */
type Entry = { id: string; body?: string; data: Record<string, unknown> };

/** The repo's projects with the couches' body, and any of its facts, replaced. */
const couchesWith = async (body: string, facts: Record<string, unknown> = {}): Promise<Entry[]> => {
  const projects = [...((await getCollection("projects")) as Entry[])];
  const i = projects.findIndex((e) => e.id === "couches");
  const couches = projects[i] as Entry;
  projects[i] = { ...couches, body, data: { ...couches.data, ...facts, body } };
  return projects;
};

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
    expect(doc.querySelector("#guide")?.textContent).toContain(t("lab.plansSoon"));
    expect(body).not.toContain("workshop/");
  });

  test("its chips, Share, and only the tabs that have something", async () => {
    const { doc } = await renderRoute(FILE, { slug: "kitchen-table" });
    const chips = [...doc.querySelectorAll(".chip")].map((c) => c.textContent?.trim());
    expect(chips[0]).toBe("2024");
    expect(chips.at(-1)).toBe(t("lab.finished"));
    expect(doc.querySelector(".dv-text [data-share]")).not.toBeNull();
    expect([...doc.querySelectorAll("[data-tab]")].map((a) => a.getAttribute("href"))).toEqual([
      "#overview",
      "#guide",
    ]);
    const bare = await renderRoute(FILE, { slug: "couches" });
    expect(bare.doc.querySelector("[data-tabs]")).toBeNull();
    expect(bare.doc.querySelector("#overview")).not.toBeNull();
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

  test("its words are its file's Markdown body, under its first part's heading", async () => {
    const { doc } = await renderRoute(FILE, { slug: "entertainment-center" });
    const prose = doc.querySelector(".prose") as HTMLElement;
    expect(prose.querySelector("h2")?.textContent).toBe(t("lab.about.builds"));
    expect(prose.querySelector("p")?.textContent).toMatch(/^My landlord said no/);
    expect(prose.querySelector("a.btn")?.getAttribute("href")).toMatch(/reddit\.com/);
    expect(doc.querySelector("#guide")?.textContent).toContain(t("fact.materials"));
  });

  test("a project with no words or links has no Overview", async () => {
    const { doc } = await renderRoute(FILE, { slug: "pyro-board" });
    expect(doc.querySelector("#overview")).toBeNull();
    expect(doc.querySelector(".prose h2")).toBeNull();
    expect(doc.querySelector('[href="#overview"]')).toBeNull();
  });

  test("a project with files in its record lists them to download", async () => {
    const pages = await withRecords(
      {
        media: [
          {
            id: "lab/projects/pyro-board",
            data: buildRecord({
              kind: "project",
              next: 3,
              files: [
                buildRecordFile({
                  n: 1,
                  kind: "pdf",
                  name: "Board Plans.pdf",
                  title: "The plans",
                  pages: 1,
                  bytes: 2_400_000,
                }),
                buildRecordFile({
                  n: 2,
                  kind: "file",
                  name: "case.3mf",
                  bytes: 84_000,
                  type: "model/3mf",
                  widths: undefined,
                }),
              ],
            }),
          },
        ],
      },
      () => import("../../../../helpers/pages"),
    );
    const { doc } = await pages.renderRoute(FILE, { slug: "pyro-board" });
    // Its only part still shows as the one tab.
    expect([...doc.querySelectorAll("[data-tab]")].map((a) => a.getAttribute("href"))).toEqual([
      "#downloads",
    ]);
    const rows = [...doc.querySelectorAll(".downloads li")].map((li) => [
      li.querySelector("a")?.getAttribute("href"),
      li.querySelector("a")?.getAttribute("download"),
      `${li.querySelector("a")?.textContent?.trim()} | ${li.querySelector("span")?.textContent}`,
    ]);
    expect(rows).toEqual([
      [
        expect.stringMatching(/\/lab\/projects\/pyro-board\/01\/[0-9a-f]{8}\/board-plans\.pdf$/),
        "Board Plans.pdf",
        "The plans | PDF · 1 page · 2.4 MB",
      ],
      [
        expect.stringMatching(/\/lab\/projects\/pyro-board\/02\/[0-9a-f]{8}\/case\.3mf$/),
        "case.3mf",
        "case.3mf | 3MF · 84 KB",
      ],
    ]);
  });

  test("held marks and Markdown in a project's words show as on other pages", async () => {
    const projects = await couchesWith("Made of ⟦oak⟧, *oiled*.");
    const pages = await withCollections({ projects }, () => import("../../../../helpers/pages"));
    const { doc } = await pages.renderRoute(FILE, { slug: "couches" });
    expect(doc.querySelector(".prose .tbd")?.textContent).toBe("oak");
    expect(doc.querySelector(".prose em")?.textContent).toBe("oiled");
  });

  test("each later part's words carry their own heading, its link follows, and its plans download", async () => {
    const plans = t("lab.about.designs");
    const projects = await couchesWith(`Built it.\n\n## ${plans}\n\nDrawn up.\n`, {
      design: { plans: "https://example.com/plans.pdf" },
      code: { link: { label: "The code", url: "https://example.com/code" } },
    });
    const pages = await withCollections({ projects }, () => import("../../../../helpers/pages"));
    const { doc } = await pages.renderRoute(FILE, { slug: "couches" });
    const heads = [...doc.querySelectorAll(".prose h2")].map((h) => h.textContent);
    expect(heads).toEqual([t("lab.about.builds"), plans]);
    expect([...doc.querySelectorAll(".prose a.btn")].map((a) => a.getAttribute("href"))).toEqual([
      "https://example.com/code",
    ]);
    const downloads = doc.querySelector("#downloads") as HTMLElement;
    expect(downloads.querySelector("a")?.getAttribute("href")).toBe(
      "https://example.com/plans.pdf",
    );
    expect(doc.querySelector('[href="#downloads"] .dv-tab-n')?.textContent).toBe("1");
  });

  test("a project's page is calm: no steps, cut list, print settings or HowTo data", async () => {
    const { body, head } = await renderRoute(FILE, { slug: "kitchen-table" });
    expect(body).not.toMatch(/Make it|Cut list|Print settings|data-project/);
    expect(head).not.toContain("HowTo");
  });
});
