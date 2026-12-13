// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// What a Lab project page shows of how to make it: which blocks appear, its names as one line, its
// files by role, their sizes and its outside sizes.
import { describe, expect, test } from "vitest";
import { useTranslations } from "../../../src/i18n/utils";
import { PROJECT_FILE_ROLES, type ProjectFile } from "../../../src/lib/content/schema";
import {
  CRAFT_KEY,
  LEVEL_KEY,
  LICENSE_KEY,
  ROLE_KEY,
  dimsOf,
  filesByRole,
  hasAids,
  hasMake,
  listText,
  sizeText,
} from "../../../src/lib/project-page";
import { buildMake } from "../../helpers/builders";

const t = useTranslations();

const file = (role: ProjectFile["role"], name: string): ProjectFile => ({
  role,
  file: name,
  path: `lab/projects/x/${name}`,
  format: "PDF",
  mime: "application/pdf",
  license: "CC-BY-4.0",
});

describe("project page parts", { tags: ["sanity"] }, () => {
  test("names read as the facts were written", () => {
    expect(listText([])).toBe("");
    expect(listText(["SPF lumber"])).toBe("SPF lumber");
    expect(listText(["SPF lumber", "common stock"])).toBe("SPF lumber and common stock");
    expect(listText(["saw", "drill", "sander"])).toBe("saw, drill and sander");
    expect(listText(["SPF lumber, refinished", "plywood"])).toBe("SPF lumber, refinished; plywood");
  });

  test("named materials and tools alone show no Make it block and no aids", () => {
    const m = buildMake({ materials: [{ name: "oak", optional: false }], tools: ["saw"] });
    expect([hasAids(m), hasMake(m)]).toEqual([false, false]);
  });

  test.each([
    ["steps", buildMake({ sections: [{ items: [{ kind: "tip", text: "Go slow." }] }] }), true],
    [
      "a measured material",
      buildMake({ materials: [{ name: "oak", amount: { from: 1, unit: "" }, optional: false }] }),
      true,
    ],
    [
      "a cut list",
      buildMake({
        cuts: [
          {
            part: "leg",
            count: 4,
            length: "1 in",
            width: "1 in",
            thickness: "1 in",
            material: "oak",
          },
        ],
      }),
      true,
    ],
    ["files only", buildMake({ files: [file("plans", "a.pdf")] }), false],
    ["print settings only", buildMake({ print: { printer: "P1S" } }), false],
  ])("%s show the Make it block", (_what, m, aids) => {
    expect(hasMake(m)).toBe(true);
    expect(hasAids(m)).toBe(aids);
  });

  test("files group by role, in the roles' order", () => {
    const groups = filesByRole([
      file("source", "a.scad"),
      file("plans", "b.pdf"),
      file("source", "c.f3d"),
    ]);
    expect(groups.map((g) => [g.role, g.files.map((f) => f.file)])).toEqual([
      ["plans", ["b.pdf"]],
      ["source", ["a.scad", "c.f3d"]],
    ]);
  });

  test("sizes read as people say them", () => {
    expect([sizeText(512), sizeText(820_400), sizeText(2_430_000)]).toEqual([
      "512 B",
      "820 KB",
      "2.4 MB",
    ]);
  });

  test("outside sizes come length, width, depth, height", () => {
    expect(dimsOf(buildMake())).toEqual([]);
    expect(
      dimsOf(buildMake({ dims: { height: "18 in", length: "48 in", depth: "15 in" } })),
    ).toEqual(["48 in", "15 in", "18 in"]);
  });

  test("every craft, level, role and license has its words", () => {
    const keys = [
      ...Object.values(CRAFT_KEY),
      ...Object.values(LEVEL_KEY),
      ...Object.values(LICENSE_KEY),
      ...PROJECT_FILE_ROLES.map((r) => ROLE_KEY[r]),
    ];
    expect(keys.filter((k) => t(k) === k)).toEqual([]);
  });
});
