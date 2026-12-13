// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A Lab project's HowTo structured data: only for written steps, with its supplies, tools, sections,
// time, cost, yield, license and files.
import { describe, expect, test } from "vitest";
import { absolute } from "../../../src/lib/config";
import { pageContext } from "../../../src/lib/html";
import { projectLd, spdxUrl } from "../../../src/lib/project-ld";
import { siteConfig } from "../../../src/site.config";
import { buildMake, buildProject } from "../../helpers/builders";

const ctx = pageContext("lab/projects/stool/");

const STEPS = buildMake({
  makes: "1 stool",
  time: "2 days",
  cost: { amount: 40, currency: "USD" },
  materials: [
    { name: "oak", amount: { from: 3, unit: "board feet" }, optional: false },
    { name: "glue", words: "some", optional: false },
  ],
  tools: ["saw"],
  sections: [
    {
      name: "Cut",
      items: [
        {
          kind: "step",
          n: 1,
          parts: [
            { kind: "text", text: "Cut " },
            { kind: "material", index: 0 },
            { kind: "text", text: " with the " },
            { kind: "tool", name: "saw" },
            { kind: "text", text: ". Wait " },
            { kind: "timer", amount: { from: 1, unit: "hour" } },
            { kind: "text", text: " for " },
            { kind: "material", index: 9 },
          ],
        },
        { kind: "tip", text: "Go slow." },
      ],
    },
  ],
  files: [
    {
      role: "plans",
      file: "plans.pdf",
      path: "lab/projects/stool/plans.pdf",
      format: "PDF",
      mime: "application/pdf",
      label: "Plans, 2 pages",
      license: "CC-BY-4.0",
    },
    {
      role: "model",
      file: "stool.step",
      path: "lab/projects/stool/stool.step",
      format: "STEP",
      mime: "model/step",
      license: "CERN-OHL-P-2.0",
    },
  ],
});

describe("projectLd", { tags: ["sanity"] }, () => {
  test("a project without written steps has none", () => {
    expect(projectLd(buildProject(), ctx)).toBeUndefined();
  });

  test("a project with steps is a HowTo", () => {
    const ld = projectLd(
      buildProject({ slug: "stool", title: "⟦Stool⟧", desc: "A stool.", year: 2024, make: STEPS }),
      ctx,
    );
    expect(ld).toEqual({
      "@context": "https://schema.org",
      "@type": "HowTo",
      name: "Stool",
      description: "A stool.",
      author: { "@type": "Person", name: siteConfig.name },
      datePublished: "2024",
      totalTime: "P2D",
      estimatedCost: { "@type": "MonetaryAmount", currency: "USD", value: 40 },
      yield: "1 stool",
      license: spdxUrl("CC-BY-4.0"),
      supply: [
        { "@type": "HowToSupply", name: "oak", requiredQuantity: "3 board feet" },
        { "@type": "HowToSupply", name: "glue" },
      ],
      tool: [{ "@type": "HowToTool", name: "saw" }],
      step: [
        {
          "@type": "HowToSection",
          name: "Cut",
          itemListElement: [{ "@type": "HowToStep", text: "Cut oak with the saw. Wait 1 hr for" }],
        },
      ],
      associatedMedia: [
        {
          "@type": "MediaObject",
          name: "Plans, 2 pages",
          contentUrl: absolute("lab/projects/stool/plans.pdf"),
          encodingFormat: "application/pdf",
          license: spdxUrl("CC-BY-4.0"),
        },
        {
          "@type": "MediaObject",
          name: "stool.step",
          contentUrl: absolute("lab/projects/stool/stool.step"),
          encodingFormat: "model/step",
          license: spdxUrl("CERN-OHL-P-2.0"),
        },
      ],
    });
  });

  test("unnamed steps are a flat list, with the photo and only the facts it has", () => {
    const ld = projectLd(
      buildProject({
        img: "yt-W6Tmg3MJHWk",
        make: buildMake({
          time: "a weekend",
          sections: [{ items: [{ kind: "step", n: 1, parts: [{ kind: "text", text: "Go." }] }] }],
        }),
      }),
      ctx,
    );
    expect(ld?.["step"]).toEqual([{ "@type": "HowToStep", text: "Go." }]);
    expect(ld?.["image"]).toEqual([expect.stringMatching(/^https:\/\//)]);
    for (const key of ["totalTime", "estimatedCost", "yield", "tool", "associatedMedia"])
      expect(ld).not.toHaveProperty(key);
  });

  test("a sample's files are left out, since they aren't there", () => {
    const ld = projectLd(buildProject({ make: { ...STEPS, sample: true } }), ctx);
    expect(ld).not.toHaveProperty("associatedMedia");
  });

  test("a section without a name in a named list takes the project's title", () => {
    const ld = projectLd(
      buildProject({
        title: "Stool",
        make: buildMake({
          sections: [{ name: "A", items: [] }, { items: [] }],
        }),
      }),
      ctx,
    );
    const step = (ld?.["step"] ?? []) as { name: string }[];
    expect(step.map((s) => s.name)).toEqual(["A", "Stool"]);
  });
});
