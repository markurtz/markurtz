// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Lab projects from their .build files: the facts on top checked by the strict schema, the steps
// read as Cooklang into materials, tools, sections, tips and waits, the licenses filled from the
// site's defaults, and every download checked for in public/. Each mistake names the file and key.
// @vitest-environment node
import { describe, expect, test } from "vitest";
import { tempDir } from "@markurtz/testing/fs";
import { readLabels } from "../../../../src/lib/content/files";
import { ContentError } from "../../../../src/lib/content/load";
import { LICENSE_OF, readProject, readProjects } from "../../../../src/lib/content/projects";
import type { ProjectRecord } from "../../../../src/lib/content/schema";
import { siteConfig } from "../../../../src/site.config";

const labels = readLabels();

/** A project file: facts as YAML lines, then the steps. */
const file = (facts: string, body = ""): string => `---\n${facts}\n---\n${body}`;

const FACTS = [
  "title: Stool",
  "desc: A small stool.",
  "year: 2024",
  "img: null",
  "tags: [furniture]",
  "order: 1",
  "build:",
  "  text: I built it.",
].join("\n");

const read = (facts = FACTS, body = "", publicDir = tempDir()): ProjectRecord =>
  readProject("projects/stool.build", "stool", file(facts, body), labels, publicDir);

/** What reading a file throws, as its issues. */
const issuesOf = (facts = FACTS, body = "", publicDir?: string): readonly string[] => {
  try {
    read(facts, body, publicDir);
  } catch (e) {
    expect(e).toBeInstanceOf(ContentError);
    expect((e as ContentError).file).toBe("projects/stool.build");
    return (e as ContentError).issues;
  }
  throw new Error("the project read without an error");
};

const STEPS = `== Cut ==

Cut @white oak{14%board feet} on the #table saw{} and #miter saw{}.

> Number every joint.

Glue with @wood glue{4%oz} and #bar clamps{6}. Wait ~glue{1%hour}.

Fix the slats with @wood screws{=14} and @felt pads{some} under the feet.
`;

describe("a project file", { tags: ["smoke"] }, () => {
  test("reads its facts, steps, materials and tools", () => {
    const w = read(
      `${FACTS}\nunits: imperial\nmaterials: [White oak, finish]\ntools: [drill]`,
      STEPS,
    );
    expect(w).toMatchObject({ slug: "stool", title: "Stool", build: { text: "I built it." } });
    expect(w).not.toHaveProperty("units");
    const m = w.make;
    expect(m?.units).toBe("imperial");
    expect(m?.materials.map((x) => x.name)).toEqual([
      "white oak",
      "wood glue",
      "wood screws",
      "felt pads",
      "finish",
    ]);
    expect(m?.materials[0]?.amount).toEqual({ from: 14, unit: "board feet", fixed: false });
    expect(m?.materials[2]?.amount).toEqual({ from: 14, unit: "", fixed: true });
    expect(m?.materials[3]?.words).toBe("some");
    expect(m?.materials[4]).toEqual({ name: "finish", optional: false });
    expect(m?.tools).toEqual(["table saw", "miter saw", "bar clamps", "drill"]);
    expect(m?.sections).toHaveLength(1);
    const [cut] = m?.sections ?? [];
    expect(cut?.name).toBe("Cut");
    expect(cut?.items.map((i) => i.kind)).toEqual(["step", "tip", "step", "step"]);
    expect(cut?.items[1]).toEqual({ kind: "tip", text: "Number every joint." });
    expect(cut?.items.flatMap((i) => (i.kind === "step" ? [i.n] : []))).toEqual([1, 2, 3]);
    const glue = cut?.items[2];
    expect(glue?.kind === "step" && glue.parts.at(-2)).toEqual({
      kind: "timer",
      amount: { from: 1, unit: "hour", fixed: true },
      name: "glue",
    });
  });

  test("reads ranges, fractions and optional materials", () => {
    const m = read(FACTS, "Sand with @sandpaper{2-3%sheets}, @oil{1/2%cup} and @?wax{}.\n").make;
    expect(m?.materials).toEqual([
      {
        name: "sandpaper",
        amount: { from: 2, to: 3, unit: "sheets", fixed: false },
        optional: false,
        note: undefined,
      },
      {
        name: "oil",
        amount: { from: 0.5, unit: "cup", fixed: false },
        optional: false,
        note: undefined,
      },
      { name: "wax", optional: true, note: undefined },
    ]);
  });

  test("with no steps has an empty make, the site's licenses and imperial units", () => {
    const m = read().make;
    expect(m).toMatchObject({
      sample: false,
      units: "imperial",
      license: siteConfig.lab.license,
      cuts: [],
      files: [],
      materials: [],
      tools: [],
      sections: [],
    });
  });

  test("a 3D print starts in metric unless it says otherwise", () => {
    expect(read(`${FACTS}\ncraft: 3d-print`).make?.units).toBe("metric");
    expect(read(`${FACTS}\ncraft: 3d-print\nunits: imperial`).make?.units).toBe("imperial");
  });

  test("keeps its facts: time, cost, size, print settings and cut list", () => {
    const m = read(
      [
        FACTS,
        "craft: woodworking",
        "difficulty: intermediate",
        "makes: 1 bench",
        "build time: 2 days",
        "cost: { amount: 180 }",
        "dims: { length: 48 in, height: 18 in }",
        "print: { printer: P1S, walls: 3, filament: 180 g }",
        "cuts:",
        "  - [leg, 4, 17 in, 2-1/2 in, 2-1/2 in, white oak]",
        "  - [top, 1, 48 in, 15 in, 1 in, white oak, glue-up of 3 boards]",
      ].join("\n"),
    ).make;
    expect(m).toMatchObject({
      craft: "woodworking",
      difficulty: "intermediate",
      makes: "1 bench",
      time: "2 days",
      cost: { amount: 180, currency: "USD" },
      dims: { length: "48 in", height: "18 in" },
      print: { printer: "P1S", walls: 3, filament: "180 g" },
    });
    expect(m?.cuts).toEqual([
      {
        part: "leg",
        count: 4,
        length: "17 in",
        width: "2-1/2 in",
        thickness: "2-1/2 in",
        material: "white oak",
        note: undefined,
      },
      {
        part: "top",
        count: 1,
        length: "48 in",
        width: "15 in",
        thickness: "1 in",
        material: "white oak",
        note: "glue-up of 3 boards",
      },
    ]);
  });
});

describe("licenses", { tags: ["sanity"] }, () => {
  test("one SPDX id sets all three", () => {
    expect(read(`${FACTS}\nlicense: MIT`).make?.license).toEqual({
      hardware: "MIT",
      software: "MIT",
      docs: "MIT",
    });
  });

  test("each one set replaces the site's default, and the rest stay", () => {
    expect(read(`${FACTS}\nlicense: { software: MIT OR Apache-2.0 }`).make?.license).toEqual({
      ...siteConfig.lab.license,
      software: "MIT OR Apache-2.0",
    });
  });

  test("each file carries the license for its role, or its own", () => {
    const dir = tempDir({
      "lab/projects/stool/plans.pdf": "%PDF",
      "lab/projects/stool/fw.ino": "void setup() {}",
      "lab/projects/stool/stool.step": "ISO-10303-21;",
    });
    const files = read(
      [
        FACTS,
        "license: { hardware: CERN-OHL-S-2.0 }",
        "files:",
        "  - { role: plans, file: plans.pdf, label: Plans }",
        "  - { role: firmware, file: fw.ino }",
        "  - { role: model, file: stool.step, license: CC0-1.0 }",
      ].join("\n"),
      "",
      dir,
    ).make?.files;
    expect(files?.map((f) => [f.role, f.license])).toEqual([
      ["plans", siteConfig.lab.license.docs],
      ["firmware", siteConfig.lab.license.software],
      ["model", "CC0-1.0"],
    ]);
    expect(LICENSE_OF.print).toBe("hardware");
  });
});

describe("files", { tags: ["sanity"] }, () => {
  test("each has its path, format, MIME type and size", () => {
    const dir = tempDir({
      "lab/projects/stool/stool.3mf": "12345",
      "lab/projects/stool/parts/leg.stp": "1",
      "lab/projects/stool/notes.weird": "1",
      "lab/projects/stool/README": "1",
    });
    const files = read(
      [
        FACTS,
        "files:",
        "  - { role: print, file: stool.3mf, app: Bambu Studio, note: both plates }",
        "  - { role: model, file: parts/leg.stp }",
        "  - { role: other, file: notes.weird }",
        "  - { role: other, file: README }",
      ].join("\n"),
      "",
      dir,
    ).make?.files;
    expect(files?.[0]).toEqual({
      role: "print",
      file: "stool.3mf",
      path: "lab/projects/stool/stool.3mf",
      format: "3MF",
      mime: "model/3mf",
      label: undefined,
      app: "Bambu Studio",
      note: "both plates",
      license: siteConfig.lab.license.hardware,
      bytes: 5,
    });
    expect(files?.slice(1).map((f) => [f.format, f.mime])).toEqual([
      ["STEP", "model/step"],
      ["WEIRD", "application/octet-stream"],
      ["FILE", "application/octet-stream"],
    ]);
  });

  test("a file missing from public/ fails the build", () => {
    expect(issuesOf(`${FACTS}\nfiles: [{ role: plans, file: plans.pdf }]`)).toEqual([
      "files.0.file: public/lab/projects/stool/plans.pdf doesn't exist",
    ]);
  });

  test("a sample's files need not exist, and have no size", () => {
    const files = read(`${FACTS}\nsample: true\nfiles: [{ role: plans, file: plans.pdf }]`).make
      ?.files;
    expect(files?.[0]?.bytes).toBeUndefined();
  });
});

describe("mistakes name the file and the key", { tags: ["sanity"] }, () => {
  test.each([
    ["an unknown key", "colour: red", /^facts: Unrecognized key: "colour"$/],
    ["an unknown craft", "craft: knitting", /^craft: /],
    ["an unknown difficulty", "difficulty: easy", /^difficulty: /],
    ["unknown units", "units: cubits", /^units: /],
    [
      "a bad currency",
      "cost: { amount: 5, currency: dollars }",
      /^cost\.currency: a currency code/,
    ],
    ["a negative cost", "cost: { amount: -5 }", /^cost\.amount: /],
    ["empty dims", "dims: {}", /^dims: give at least one of its sizes$/],
    [
      "a size that isn't a length",
      "dims: { height: tall }",
      /^dims\.height: "tall" isn't a length/,
    ],
    ["a bad license", "license: my own", /^license: /],
    ["a bad part license", "license: { docs: all rights }", /^license\.docs: an SPDX license/],
    ["filament by length", "print: { filament: 60 m }", /^print\.filament: filament by weight/],
    ["a cut list row too short", "cuts: [[leg, 4, 17 in]]", /^cuts\.0: /],
    ["a cut list count of 0", "cuts: [[leg, 0, 17 in, 2 in, 2 in, oak]]", /^cuts\.0\.1: /],
    ["a cut list length", "cuts: [[leg, 4, long, 2 in, 2 in, oak]]", /^cuts\.0\.2: "long" isn't/],
    ["a file role", "files: [{ role: photo, file: a.jpg }]", /^files\.0\.role: /],
    [
      "a file outside its folder",
      "files: [{ role: plans, file: ../a.pdf }]",
      /^files\.0\.file: a file name/,
    ],
    [
      "G-code",
      "files: [{ role: print, file: a.gcode }]",
      /^files\.0\.file: G-code fits one printer/,
    ],
    ["a sample flag that isn't true", "sample: false", /^sample: /],
  ])("%s", (_what, line, message) => {
    expect(issuesOf(`${FACTS}\n${line}`)[0]).toMatch(message);
  });

  test("a project with no build, design or code", () => {
    expect(issuesOf(FACTS.replace(/build:\n {2}text: I built it\./, ""))).toEqual([
      "facts: a project needs a build, a design or code",
    ]);
  });

  test("facts without --- lines around them", () => {
    expect(() => readProject("projects/stool.build", "stool", FACTS, labels, tempDir())).toThrow(
      /the facts at the top need --- above and below them/,
    );
  });

  test("facts that aren't YAML", () => {
    expect(issuesOf("title: [unclosed")[0]).toMatch(/^facts: /);
  });

  test("empty facts", () => {
    expect(issuesOf("")[0]).toMatch(/^order: /);
  });

  test("a wait with no time", () => {
    expect(issuesOf(FACTS, "Wait ~cure{some} and then go on.\n")).toEqual([
      'steps: the wait "cure" needs a time, such as ~glue{1%hour}',
    ]);
  });

  test("a material whose unit can't be read", () => {
    expect(issuesOf(FACTS, "Use @glue{4%oz/2}.\n")).toEqual([
      'steps: the unit "oz/2" of glue can\'t be read',
    ]);
  });

  test("steps the parser can't read", () => {
    expect(issuesOf(FACTS, "Wait ~{}.\n")[0]).toMatch(/^steps: .*check every @material/);
  });
});

describe("every project file", { tags: ["sanity"] }, () => {
  test("is read in name order, named by its file", () => {
    const root = tempDir({
      "projects/b-stool.build": file(FACTS.replace("order: 1", "order: 2")),
      "projects/a-stool.build": file(FACTS),
      "projects/notes.txt": "not a project",
    });
    expect(readProjects(root, labels, tempDir()).map((e) => [e.id, e.data.slug])).toEqual([
      ["a-stool", "a-stool"],
      ["b-stool", "b-stool"],
    ]);
  });

  test("checks downloads in public/ beside src/ by default", () => {
    const site = tempDir({
      "src/content/projects/stool.build": file(
        `${FACTS}\nfiles: [{ role: plans, file: plans.pdf }]`,
      ),
      "public/lab/projects/stool/plans.pdf": "%PDF",
    });
    expect(readProjects(`${site}/src/content`, labels)[0]?.data.make?.files[0]?.bytes).toBe(4);
  });

  test("a content folder without projects has none", () => {
    expect(readProjects(tempDir(), labels)).toEqual([]);
  });
});
