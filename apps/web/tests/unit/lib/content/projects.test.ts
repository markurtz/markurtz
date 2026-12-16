// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// Lab's projects as Markdown files: the front matter checked strictly, the slug from the file's
// name, and the body split into each part's words by its `## ` headings.
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { useTranslations } from "../../../../src/i18n/utils";
import { readContent, readProjects } from "../../../../src/lib/content/files";
import { projectProse } from "../../../../src/lib/content/load";
import { buildProjectRecord } from "../../../helpers/builders";

const t = useTranslations();

const copies: string[] = [];
afterEach(() => {
  for (const dir of copies.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A copy of src/content/ with one project file written as given. */
const withProject = (slug: string, text: string): string => {
  const root = mkdtempSync(join(tmpdir(), "projects-"));
  copies.push(root);
  cpSync("src/content", root, { recursive: true });
  writeFileSync(join(root, "projects", `${slug}.md`), text);
  return root;
};

/** A project file: its front matter lines, then its body. */
const file = (facts: string, body = ""): string =>
  `---\norder: 9001\ntitle: A stool\ndesc: A stool.\nyear: 2024\nimg: null\ntype: woodworking\ntags: []\n${facts}\n---\n${body}`;

describe("project files", { tags: ["sanity"] }, () => {
  test("every project is a Markdown file named after its slug, its body kept", () => {
    const projects = readProjects();
    expect(projects.length).toBeGreaterThan(0);
    for (const p of projects) {
      expect(p.data.slug).toBe(p.id);
      expect(p.data.body).toBe(p.body);
    }
    const couches = projects.find((p) => p.id === "couches");
    expect(couches?.body.trim()).toMatch(/^I started from IKEA couches/);
  });

  test("a project's body is its first part's words", () => {
    const w = readContent().projects.find((p) => p.slug === "entertainment-center");
    expect(w?.sub).toBe("builds");
    expect(w?.text).toMatch(/^My landlord said no/);
    expect(w?.materials).toBe("SPF lumber, refinished; plywood; angled metal bars");
    expect(w?.ext?.label).toBe("Watch the time-lapse on Reddit");
  });

  test("a project with no words has no text", () => {
    const w = readContent().projects.find((p) => p.slug === "pyro-board");
    expect(w?.text).toBeUndefined();
  });

  test("a new file joins with its words split by part", () => {
    const root = withProject(
      "stool",
      file(
        "build:\n  materials: Oak\ndesign:\n  plans: soon",
        `\nI built it.\n\n## ${t("lab.about.designs")}\n\nThe plans are *simple*.\n`,
      ),
    );
    const parts = readContent(root).projects.filter((p) => p.slug === "stool");
    expect(parts.map((p) => [p.sub, p.text])).toEqual([
      ["builds", "I built it."],
      ["designs", "The plans are *simple*."],
    ]);
  });

  test.each([
    ["a part's words as a field", "build:\n  text: Built.", /build: Unrecognized key: "text"/],
    ["a slug in the front matter", "slug: stool\nbuild: {}", /the file: Unrecognized key: "slug"/],
    ["an unknown field", "build: {}\nlicense: MIT", /Unrecognized key: "license"/],
    ["a priority that isn't 1, 2 or 3", "priority: 4\nbuild: {}", /priority/],
    ["no part", "priority: 1", /needs a build, a design or code/],
  ])("%s fails the build, naming the file", (_what, facts, message) => {
    const root = withProject("stool", file(facts));
    expect(() => readContent(root)).toThrow(/projects\/stool\.md is not valid/);
    expect(() => readContent(root)).toThrow(message);
  });

  test("a file with no front matter fails the build, naming it", () => {
    const root = withProject("stool", "Just words.\n");
    expect(() => readContent(root)).toThrow(/stool\.md is not valid:\n {2}- the file: no front/);
  });

  test("a heading that isn't a later part's fails the build, naming the file", () => {
    const root = withProject("stool", file("build: {}", "Built.\n\n## Extras\n\nMore.\n"));
    expect(() => readContent(root)).toThrow(/src\/content\/projects\/ is not valid/);
    expect(() => readContent(root)).toThrow(/stool\.md: "## Extras" isn't a heading/);
  });
});

/** A record named s with the body and parts given: all three by default. */
const record = (body: string | undefined, parts: object = { build: {}, design: {}, code: {} }) =>
  buildProjectRecord({ slug: "s", build: undefined, body, ...parts });

describe("projectProse", { tags: ["sanity"] }, () => {
  const plans = `## ${t("lab.about.designs")}`;
  const code = `## ${t("lab.about.code")}`;

  test("the body before any heading is the first part's, each heading starts a later part's", () => {
    expect(projectProse(record(`Built.\n\n${plans}\n\nDrawn.\n\n${code} ##\n\nCoded.`))).toEqual({
      texts: { builds: "Built.", designs: "Drawn.", code: "Coded." },
      issues: [],
    });
  });

  test("the first part's words go first; a part with no words has none", () => {
    expect(projectProse(record(`${code}\n\nCoded.\r\n`)).texts).toEqual({ code: "Coded." });
    expect(projectProse(record(undefined)).texts).toEqual({});
    expect(projectProse(record("Drawn.", { design: {} })).texts).toEqual({ designs: "Drawn." });
  });

  test("a heading inside fenced code is words", () => {
    const body = `Built.\n\n\`\`\`\`md\n${plans}\n\`\`\`\nstill\n\`\`\`\`\n\n~~~\n${code}\n~~~`;
    expect(projectProse(record(body))).toEqual({ texts: { builds: body }, issues: [] });
  });

  test.each([
    ["an unknown heading", "Built.\n\n## Notes\n\nMore.", `"## Notes"`],
    ["the first part's own heading", `## ${t("lab.about.builds")}\n\nBuilt.`, "How I built it"],
    ["parts out of order", `${code}\n\nCoded.\n\n${plans}\n\nDrawn.`, `"${plans}"`],
    ["a part twice", `${plans}\n\nA.\n\n${plans}\n\nB.`, `"${plans}"`],
  ])("%s is an issue, and its words belong to no part", (_what, body, named) => {
    const { texts, issues } = projectProse(record(body));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain(named);
    expect(issues[0]).toContain(`use "${plans}" or "${code}"`);
    expect(Object.values(texts)).not.toContain("More.");
  });

  test("a heading in a project with one part asks for its words without one", () => {
    const { issues } = projectProse(record(`${plans}\n\nDrawn.`, { build: {} }));
    expect(issues).toEqual([
      `s.md: "${plans}" isn't a heading for a later part of it, in order; with one part, write its words without a ## heading`,
    ]);
  });
});
