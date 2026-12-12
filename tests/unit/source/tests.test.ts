// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The test layout lint: every file under a tests/ folder
// sits in a tier, every unit test mirrors one source file (or is a rules test in
// tests/unit/source/), and no test builds content by hand. Tags are checked as each test runs
// (tests/helpers/tags.ts).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { HEADER_LINE, layoutProblem, mirrorsOf, textProblem } from "../../helpers/layout";
import { tagProblem } from "../../helpers/tags";

/** Every tracked or new file under a tests/ folder. */
const TEST_FILES = execFileSync(
  "git",
  [
    "ls-files",
    "--cached",
    "--others",
    "--exclude-standard",
    "tests",
    "apps/*/tests",
    "packages/*/tests",
    "tools/*/tests",
    "infra/tests",
  ],
  { encoding: "utf8" },
)
  .split("\n")
  .filter((f) => f && existsSync(f));

describe("layoutProblem", { tags: ["sanity"] }, () => {
  test.each([
    ["tests/README.md", undefined],
    ["tests/unit/lib/html.test.ts", undefined],
    ["tests/unit/scripts/art/x.browser.test.ts", undefined],
    ["tests/e2e/pages.spec.ts", undefined],
    ["tests/helpers/builders.ts", undefined],
    ["tests/helpers/TEMPLATE.test.ts", undefined],
    ["packages/icons/tests/unit/render.test.ts", undefined],
    ["apps/api/tests/integration/worker.test.ts", undefined],
    ["tools/media/tests/unit/studio.test.ts", undefined],
    ["infra/tests/unit/account.tftest.hcl", undefined],
    ["tests/unit/account.tftest.hcl", "is not a .test.ts file"],
    ["tests/fixtures/events/push.json", undefined],
    ["tests/fixtures/a.ts", "is code in tests/fixtures/, which holds only recorded data"],
    [
      "tests/x.test.ts",
      "sits outside a tier folder (tests/unit, integration, e2e, helpers or fixtures)",
    ],
    [
      "tests/data/a.json",
      "sits in tests/data/, which is not a tier (unit, integration, e2e, helpers, fixtures)",
    ],
    [
      "tests/helpers/a.test.ts",
      "is a test in tests/helpers/, which holds only shared setup and the template",
    ],
    ["tests/e2e/a.test.ts", "is not a .spec.ts file (Playwright)"],
    ["tests/unit/a.spec.ts", "is not a .test.ts file"],
    ["tests/unit/lib/a.browser.test.ts", "is a browser test outside tests/unit/scripts/"],
  ])("%s → %s", (file, problem) => {
    expect(layoutProblem(file)).toBe(problem);
  });
});

describe("mirrorsOf", { tags: ["sanity"] }, () => {
  test.each([
    ["tests/unit/lib/html.test.ts", "src/lib/html.ts"],
    ["tests/unit/components/Btn.test.ts", "src/components/Btn.astro"],
    ["tests/unit/scripts/art/art-page.browser.test.ts", "src/scripts/art/art-page.js"],
    ["tests/unit/tasks/web/lib/colors.test.ts", ".mise/tasks/web/lib/colors.ts"],
    ["apps/api/tests/unit/links.test.ts", "apps/api/src/links.ts"],
    ["tools/media/tests/unit/studio.test.ts", "tools/media/src/studio.ts"],
    ["packages/icons/tests/unit/render.test.ts", "packages/icons/src/render.ts"],
    ["tests/unit/github/scripts/release.test.ts", ".github/scripts/release.mjs"],
    ["tests/unit/tasks/repo/scan.test.ts", ".mise/tasks/repo/scan"],
    ["tests/unit/tasks/lib/verb.test.ts", ".mise/tasks/lib/verb.sh"],
  ])("%s may mirror %s", (file, source) => {
    expect(mirrorsOf(file)).toContain(source);
  });

  test("a rules test mirrors nothing, and a non-unit file has no candidates", () => {
    expect(mirrorsOf("tests/unit/source/pages.test.ts")).toBeUndefined();
    expect(mirrorsOf("tests/unit/github/uses.test.ts")).toBeUndefined();
    expect(mirrorsOf("tests/integration/site-pages.test.ts")).toEqual([]);
  });
});

describe("textProblem", { tags: ["sanity"] }, () => {
  const HEADER = HEADER_LINE;
  test.each([
    ["no header", "tests/unit/a.test.ts", "import x;\n", "does not start with the SPDX header"],
    [
      "a hand-built entry",
      "tests/unit/a.test.ts",
      `${HEADER}const e = {\n  id: "2026-01-a",\n  data: { title: "A" } };\n`,
      "builds a content record by hand: use a builder from tests/helpers/builders.ts",
    ],
    [
      "a hand-built record",
      "tests/unit/a.test.ts",
      `${HEADER}const r = [\n  {\n    slug: "a",\n    title: "A" }];\n`,
      "builds a content record by hand: use a builder from tests/helpers/builders.ts",
    ],
    [
      "a builder's own file",
      "tests/helpers/builders.ts",
      `${HEADER}({ slug: "a",\n title: "A" });\n`,
      undefined,
    ],
    ["a clean test", "tests/unit/a.test.ts", `${HEADER}buildPost({ slug: "a" });\n`, undefined],
    [
      "a builder's overrides",
      "tests/unit/a.test.ts",
      `${HEADER}buildWork({\n  slug: "a",\n  title: "A" });\n`,
      undefined,
    ],
  ])("%s", (_, file, text, problem) => {
    expect(textProblem(file, text)).toBe(problem);
  });
});

describe("every test file", { tags: ["smoke"] }, () => {
  test.each(TEST_FILES)("%s sits in the layout and follows the file rules", (file) => {
    expect(layoutProblem(file)).toBeUndefined();
    const text = file.endsWith(".ts") ? readFileSync(file, "utf8") : undefined;
    expect(text === undefined ? undefined : textProblem(file, text)).toBeUndefined();
    // A unit test with no source file to mirror shows the files it could mirror.
    const sources = mirrorsOf(file) ?? [];
    const unmatched = sources.length > 0 && !sources.some((s) => existsSync(s)) ? sources : [];
    expect(unmatched).toEqual([]);
  });
});

describe("tagProblem", { tags: ["sanity"] }, () => {
  test.each([
    [["sanity"], undefined],
    [["regression", "on_nightly"], undefined],
    [["smoke", "live"], undefined],
    [[], "needs exactly one intent tag (smoke, sanity, regression), has none"],
    [
      ["smoke", "sanity"],
      "needs exactly one intent tag (smoke, sanity, regression), has smoke, sanity",
    ],
    [["sanity", "on_main", "on_weekly"], "has more than one cadence tag: on_main, on_weekly"],
  ])("%j → %s", (tags, problem) => {
    expect(tagProblem(tags)).toBe(problem);
  });
});

describe("the client scripts' own tests", { tags: ["sanity"] }, () => {
  test.each(["viewer", "more", "media", "pic"])(
    "src/scripts/%s.ts has a unit test file",
    (name) => {
      expect(existsSync(`tests/unit/scripts/${name}.test.ts`)).toBe(true);
    },
  );
});
