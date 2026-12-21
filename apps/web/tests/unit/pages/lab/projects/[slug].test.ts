// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A Lab project's page: one per project, its details view (opening the way its page document's top
// says) with chips and one Download button for its files, then its words (its page's intro), then
// its Story (its photos on a timeline) and its Guide (made from a guide.cook) when it has them.
import { describe, expect, onTestFinished, test, vi } from "vitest";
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
    const heads = [...doc.querySelectorAll(".dv-intro h2")].map((h) => h.textContent);
    expect(heads[0]).toBe(t("lab.about.builds"));
    // Plans not posted yet is one of its chips, as its materials are.
    const chips = [...doc.querySelectorAll(".chip")].map((c) => c.textContent?.trim());
    expect(chips).toContain(t("lab.plansSoon"));
    expect(body).not.toContain("workshop/");
  });

  test("its chips end with its status, Share is in its top, and it has no tabs without a guide", async () => {
    const { doc } = await renderRoute(FILE, { slug: "kitchen-table" });
    const chips = [...doc.querySelectorAll(".chip")].map((c) => c.textContent?.trim());
    expect(chips[0]).toBe("2024");
    expect(chips.at(-1)).toBe(t("lab.finished"));
    expect(doc.querySelector(".dv-text [data-share]")).not.toBeNull();
    expect(doc.querySelector("[data-tab]")).toBeNull();
    expect(doc.querySelector("#guide")).toBeNull();
    expect(doc.querySelector("[data-dock]")).toBeNull();
    // No files, so no Download button.
    expect(doc.querySelector("[data-download]")).toBeNull();
  });

  test("its trail leads back to Projects", async () => {
    const { doc } = await renderRoute(FILE, { slug: "kitchen-table" });
    expect(doc.querySelector("h1 a.ph-up")?.getAttribute("href")).toBe("../../../lab/projects/");
  });

  test("missing project facts are hidden", async () => {
    const { doc } = await renderRoute(FILE, { slug: "couches" });
    const chips = [...doc.querySelectorAll(".chip")].map((c) => c.textContent?.trim());
    expect(chips).not.toContain(t("lab.plansSoon"));
  });

  test("what it took shows among its chips, before its status", async () => {
    const projects = await couchesWith("Built it.", {
      build: { time: "2 weekends", dims: "84 × 36 in", cost: "About $300" },
      design: { plans: "soon", files: "PDF · 14 pages" },
    });
    const pages = await withCollections({ projects }, () => import("../../../../helpers/pages"));
    const { doc } = await pages.renderRoute(FILE, { slug: "couches" });
    const chips = [...doc.querySelectorAll(".chip")].map((c) => c.textContent?.trim());
    expect(chips.slice(-6)).toEqual([
      "2 weekends",
      "84 × 36 in",
      "About $300",
      "PDF · 14 pages",
      t("lab.plansSoon"),
      t("lab.finished"),
    ]);
  });

  test("its words are its file's Markdown body, under its first part's heading", async () => {
    const { doc } = await renderRoute(FILE, { slug: "entertainment-center" });
    const prose = doc.querySelector(".dv-intro") as HTMLElement;
    expect(prose.querySelector("h2")?.textContent).toBe(t("lab.about.builds"));
    expect(prose.querySelector("p")?.textContent).toMatch(/^My landlord said no/);
    expect(prose.querySelector("a.btn")?.getAttribute("href")).toMatch(/reddit\.com/);
  });

  test("a project with no words or links has no intro", async () => {
    const { doc } = await renderRoute(FILE, { slug: "pyro-board" });
    expect(doc.querySelector(".dv-intro")).toBeNull();
    expect(doc.querySelector(".prose h2")).toBeNull();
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
    // No Downloads tab: one Download button in its top, beside Share.
    expect(doc.querySelector("[data-tab]")).toBeNull();
    const box = doc.querySelector(".dv-text [data-download]") as HTMLElement;
    expect(
      box.nextElementSibling?.matches("[data-share]") ??
        box.parentElement?.querySelector("[data-share]"),
    ).toBeTruthy();
    expect(box.querySelector("summary")?.textContent?.trim()).toBe(t("lab.download"));
    expect(box.querySelector("[data-dl-all]")?.textContent?.trim()).toBe(t("lab.downloadAll"));
    const rows = [...box.querySelectorAll(".dl-list li")].map((li) => [
      li.querySelector("a")?.getAttribute("href"),
      li.querySelector("a")?.getAttribute("download"),
      `${li.querySelector("b")?.textContent?.trim()} | ${li.querySelector("small")?.textContent}`,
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
    const heads = [...doc.querySelectorAll(".dv-intro h2")].map((h) => h.textContent);
    expect(heads).toEqual([t("lab.about.builds"), plans]);
    expect([...doc.querySelectorAll(".dv-intro a.btn")].map((a) => a.getAttribute("href"))).toEqual(
      ["https://example.com/code"],
    );
    // Plans kept elsewhere are a link in the Download list, and one entry has no Download all.
    const box = doc.querySelector("[data-download]") as HTMLElement;
    expect([...box.querySelectorAll(".dl-list a")].map((a) => a.getAttribute("href"))).toEqual([
      "https://example.com/plans.pdf",
    ]);
    expect(box.querySelector("[data-dl-all]")).toBeNull();
  });

  test("a project's page is calm: no steps, cut list, print settings or HowTo data", async () => {
    const { body, head } = await renderRoute(FILE, { slug: "kitchen-table" });
    expect(body).not.toMatch(/Make it|Cut list|Print settings|data-project/);
    expect(head).not.toContain("HowTo");
  });

  describe("with a guide", () => {
    /** The page over the repo's projects, with the sample guide (tests/fixtures/guides/) for the couches. */
    const withGuide = async (facts: Record<string, unknown> = {}, photos = 1) => {
      vi.doMock("../../../../../src/lib/content/guides", async (load) => {
        const real = await load<typeof import("../../../../../src/lib/content/guides")>();
        return {
          ...real,
          readGuides: (...[, projects, gear, records]: Parameters<typeof real.readGuides>) =>
            real.readGuides("tests/fixtures/guides", projects, gear, records),
        };
      });
      onTestFinished(() => {
        vi.doUnmock("../../../../../src/lib/content/guides");
      });
      const projects = await couchesWith("Built it.", facts);
      const media = [
        ...((await getCollection("media")) as Entry[]),
        {
          id: "lab/projects/couches",
          data: buildRecord({
            kind: "project",
            files: Array.from({ length: photos }, (_, i) =>
              buildRecordFile({ n: i + 1, alt: i ? `Photo ${i + 1}.` : "The frame, cut." }),
            ),
          }),
        },
      ];
      return withCollections({ projects, media }, () => import("../../../../helpers/pages"));
    };

    test("its Guide shows materials, tools linked to Toolkit, parts, steps, a step's photo and Build", async () => {
      const pages = await withGuide({ steps: { 2: 1 } });
      const { doc } = await pages.renderRoute(FILE, { slug: "couches" });
      // Its one part, so no tab bar.
      expect(doc.querySelector("[data-tab]")).toBeNull();
      const guide = doc.querySelector("#guide") as HTMLElement;
      expect(guide.getAttribute("data-recipe")).toBe("lab/projects/couches");
      expect(
        [...guide.querySelectorAll(".rc-list li")].map((li) =>
          li.textContent?.replace(/\s+/g, " ").trim(),
        ),
      ).toEqual(["6 2x4 boards", "2 oz wood glue", "24 screws", "4 corner brackets"]);
      const tools = [...guide.querySelectorAll(".guide-tools a")];
      expect(tools.map((a) => a.textContent)).toEqual([
        "Ryobi table saw",
        "Ryobi sanders",
        "Ryobi drills",
      ]);
      expect(tools[0]?.getAttribute("href")).toMatch(/toolkit\/\?for=lab\/projects\/couches#/);
      expect([...guide.querySelectorAll(".rc-part")].map((h) => h.textContent)).toEqual([
        "Cut the frame",
        "Put it together",
      ]);
      expect(guide.querySelectorAll(".rc-step")).toHaveLength(4);
      const photo = guide.querySelector('[data-rc-step="2"] .guide-photo img:not(.pic-blur)');
      expect(photo?.getAttribute("alt")).toBe("The frame, cut.");
      expect(guide.querySelector('[data-rc-step="1"] .guide-photo')).toBeNull();
      expect(guide.querySelector('[data-rc-step="3"] .rc-timer')?.textContent?.trim()).toBe(
        "30 minutes",
      );
      expect(guide.querySelector("[data-rc-cook]")?.textContent?.trim()).toBe(t("lab.build"));
      expect(guide.querySelector(".rc-note")?.textContent).toBe(
        "Check the frame is square before the glue sets.",
      );
      // Build's copy for the dock, and the dock.
      const cook = JSON.parse(guide.querySelector("[data-cook-recipe]")?.textContent ?? "{}") as {
        kind: string;
        steps: { n: number; photo?: { alt: string }; tools?: { name: string; href?: string }[] }[];
      };
      expect(cook.kind).toBe("guide");
      expect(cook.steps.map((st) => st.photo?.alt)).toEqual([
        undefined,
        "The frame, cut.",
        undefined,
        undefined,
      ]);
      expect(cook.steps[0]?.tools?.[0]).toMatchObject({
        name: "Ryobi table saw",
        href: expect.stringContaining("toolkit/"),
      });
      expect(doc.querySelector("[data-dock='cook']")).not.toBeNull();
    });

    test("with a Story too, both are tabs, Story first", async () => {
      const pages = await withGuide({}, 3);
      const { doc } = await pages.renderRoute(FILE, { slug: "couches" });
      expect([...doc.querySelectorAll("[data-tab]")].map((b) => b.textContent?.trim())).toEqual([
        t("lab.tab.story"),
        t("lab.tab.guide"),
      ]);
      expect(doc.querySelector(".dv-panels #story + #guide")).not.toBeNull();
    });

    test("its guide's tools join the gear its chips link to Toolkit", async () => {
      const pages = await withGuide({ gear: [] });
      const { doc } = await pages.renderRoute(FILE, { slug: "couches" });
      const linked = [...doc.querySelectorAll(".chip a, a.chip")].map((a) => a.textContent?.trim());
      expect(linked).toEqual(expect.arrayContaining(["Ryobi table saw", "Ryobi drills"]));
    });
  });
  describe("with photos", () => {
    /** The page over the repo's projects, with a media record of `n` photos for the couches. */
    const withPhotos = async (n: number, facts: Record<string, unknown> = {}) => {
      const projects = await couchesWith("Built it.", facts);
      const media = [
        ...((await getCollection("media")) as Entry[]),
        {
          id: "lab/projects/couches",
          data: buildRecord({
            kind: "project",
            files: Array.from({ length: n }, (_, i) =>
              buildRecordFile({
                n: i + 1,
                alt: `Photo ${i + 1}.`,
                taken: `2024-05-0${(i % 9) + 1}T10:00:00`,
              }),
            ),
          }),
        },
      ];
      return withCollections({ projects, media }, () => import("../../../../helpers/pages"));
    };

    test("its top opens the way its page document says, its other covers as a slideshow", async () => {
      const pages = await withPhotos(4, { top: { layout: "behind", covers: [2, 3] } });
      const { doc } = await pages.renderRoute(FILE, { slug: "couches" });
      expect(doc.querySelector("header.dv")?.classList.contains("dv--behind")).toBe(true);
      expect(doc.querySelector("[data-slides]")).not.toBeNull();
    });

    test("its Story, once it has photos beyond its top's, puts them all on a timeline, alone with no tab bar", async () => {
      const pages = await withPhotos(4, { top: { covers: [2] } });
      const { doc } = await pages.renderRoute(FILE, { slug: "couches" });
      // Side by default.
      expect(doc.querySelector("header.dv")?.classList.contains("dv--side")).toBe(true);
      expect(doc.querySelector("[data-tab]")).toBeNull();
      const story = doc.querySelector("#story") as HTMLElement;
      expect(story.getAttribute("aria-label")).toBe(t("lab.tab.story"));
      expect(story.querySelectorAll("[data-lightbox]")).toHaveLength(4);
      // A few photos get no toolbar.
      expect(doc.querySelector("[data-toolbar]")).toBeNull();
      expect(doc.querySelector("[data-page-panels]")).toBeNull();
    });

    test("only its top's photo makes no Story", async () => {
      const pages = await withPhotos(1);
      const { doc } = await pages.renderRoute(FILE, { slug: "couches" });
      expect(doc.querySelector("#story")).toBeNull();
      expect(doc.querySelector(".dv-panels")).toBeNull();
    });

    test("many photos get the toolbar over the Story", async () => {
      const pages = await withPhotos(30);
      const { doc } = await pages.renderRoute(FILE, { slug: "couches" });
      // The toolbar sits in the Story's panel, so it hides with it when the Guide is open.
      const story = doc.querySelector("#story[data-page-panels]") as HTMLElement;
      expect(story.querySelector("[data-toolbar]")).not.toBeNull();
      expect(doc.querySelectorAll("[data-toolbar]")).toHaveLength(1);
    });
  });
});
