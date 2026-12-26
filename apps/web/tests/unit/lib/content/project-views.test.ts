// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// A Lab project's words, split between its parts by their headings.
// @vitest-environment node
import { describe, expect, test } from "vitest";
import { useTranslations } from "../../../../src/i18n/utils";
import { projectProse } from "../../../../src/lib/content/project-views";
import { buildProjectRecord } from "../../../helpers/builders";

/** A record named s with the body and parts given: all three by default. */
const projectRecord = (
  body: string | undefined,
  parts: object = { build: {}, design: {}, code: {} },
) => buildProjectRecord({ slug: "s", build: undefined, body, ...parts });

describe("projectProse", { tags: ["sanity"] }, () => {
  const t = useTranslations();
  const plans = `## ${t("lab.about.designs")}`;
  const code = `## ${t("lab.about.code")}`;

  test("the body before any heading is the first part's, each heading starts a later part's", () => {
    expect(
      projectProse(projectRecord(`Built.\n\n${plans}\n\nDrawn.\n\n${code} ##\n\nCoded.`)),
    ).toEqual({
      texts: { builds: "Built.", designs: "Drawn.", code: "Coded." },
      issues: [],
    });
  });

  test("the first part's words go first; a part with no words has none", () => {
    expect(projectProse(projectRecord(`${code}\n\nCoded.\r\n`)).texts).toEqual({ code: "Coded." });
    expect(projectProse(projectRecord(undefined)).texts).toEqual({});
    expect(projectProse(projectRecord("Drawn.", { design: {} })).texts).toEqual({
      designs: "Drawn.",
    });
  });

  test("a heading inside fenced code is words", () => {
    const body = `Built.\n\n\`\`\`\`md\n${plans}\n\`\`\`\nstill\n\`\`\`\`\n\n~~~\n${code}\n~~~`;
    expect(projectProse(projectRecord(body))).toEqual({ texts: { builds: body }, issues: [] });
  });

  test.each([
    ["an unknown heading", "Built.\n\n## Notes\n\nMore.", `"## Notes"`],
    ["the first part's own heading", `## ${t("lab.about.builds")}\n\nBuilt.`, "How I built it"],
    ["parts out of order", `${code}\n\nCoded.\n\n${plans}\n\nDrawn.`, `"${plans}"`],
    ["a part twice", `${plans}\n\nA.\n\n${plans}\n\nB.`, `"${plans}"`],
  ])("%s is an issue, and its words belong to no part", (_what, body, named) => {
    const { texts, issues } = projectProse(projectRecord(body));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain(named);
    expect(issues[0]).toContain(`use "${plans}" or "${code}"`);
    expect(Object.values(texts)).not.toContain("More.");
  });

  test("a heading in a project with one part asks for its words without one", () => {
    const { issues } = projectProse(projectRecord(`${plans}\n\nDrawn.`, { build: {} }));
    expect(issues).toEqual([
      `s/page.yaml: intro: "${plans}" isn't a heading for a later part of it, in order; with one part, write its words without a ## heading`,
    ]);
  });
});
