// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The test layout lint: every file under a tests/ folder sits in a tier, every unit test mirrors
// one source file (or is a rules test in a source/ or rules/ folder), and no test builds content by
// hand. Tags are checked as each test runs (packages/testing/src/tags.ts).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { HEADER_LINE, layoutProblem, mirrorsOf, textProblem } from "../../helpers/layout";
import { tagProblem } from "@markurtz/testing/tags";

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
    ".github/tests",
    ".mise/tests",
  ],
  { encoding: "utf8" },
)
  .split("\n")
  .filter((f) => f && existsSync(f));

describe("layoutProblem", { tags: ["sanity"] }, () => {
  test.each([
    ["tests/README.md", undefined],
    ["apps/api/tests/tsconfig.json", undefined],
    ["tests/package.json", undefined],
    ["tests/.mise/config.toml", undefined],
    ["tests/.mise/tasks/test", undefined],
    ["tests/playwright.config.ts", undefined],
    ["apps/web/tests/unit/lib/html.test.ts", undefined],
    ["apps/web/tests/unit/scripts/art/x.browser.test.ts", undefined],
    ["apps/web/tests/e2e/pages.spec.ts", undefined],
    ["apps/web/tests/helpers/builders.ts", undefined],
    ["apps/web/tests/helpers/TEMPLATE.test.ts", undefined],
    ["packages/icons/tests/unit/render.test.ts", undefined],
    ["tests/integration/worker.test.ts", undefined],
    ["tests/e2e/clients.spec.ts", undefined],
    ["tools/manage/tests/unit/studio.test.ts", undefined],
    ["infra/tests/unit/account.tftest.hcl", undefined],
    [".github/tests/unit/uses.test.ts", undefined],
    [".github/tests/fixtures/events/push.json", undefined],
    [".mise/tests/unit/lib/task.test.ts", undefined],
    ["apps/web/tests/unit/account.tftest.hcl", "is not a .test.ts file"],
    [
      "apps/web/tests/package.json",
      "sits outside a tier folder (tests/unit, integration, e2e, helpers or fixtures)",
    ],
    [
      "tests/unit/a.test.ts",
      "is a unit test in the root tests/, which holds only tests that join projects: workflow tests go in .github/tests/, mise and repo tests in .mise/tests/",
    ],
    ["docs/tests/a.test.ts", "sits outside every tests/ folder"],
    [".github/tests/fixtures/a.ts", "is code in tests/fixtures/, which holds only recorded data"],
    [
      "apps/web/tests/x.test.ts",
      "sits outside a tier folder (tests/unit, integration, e2e, helpers or fixtures)",
    ],
    [
      ".mise/tests/data/a.json",
      "sits in tests/data/, which is not a tier (unit, integration, e2e, helpers, fixtures)",
    ],
    [
      "apps/web/tests/helpers/a.test.ts",
      "is a test in tests/helpers/, which holds only shared setup and the template",
    ],
    ["tests/e2e/a.test.ts", "is not a .spec.ts file (Playwright)"],
    ["apps/web/tests/unit/a.spec.ts", "is not a .test.ts file"],
    ["apps/web/tests/unit/lib/a.browser.test.ts", "is a browser test outside tests/unit/scripts/"],
  ])("%s → %s", (file, problem) => {
    expect(layoutProblem(file)).toBe(problem);
  });
});

describe("mirrorsOf", { tags: ["sanity"] }, () => {
  test.each([
    ["apps/web/tests/unit/lib/html.test.ts", "apps/web/src/lib/html.ts"],
    ["apps/web/tests/unit/components/Btn.test.ts", "apps/web/src/components/Btn.astro"],
    [
      "apps/web/tests/unit/scripts/art/art-page.browser.test.ts",
      "apps/web/src/scripts/art/art-page.js",
    ],
    ["apps/web/tests/unit/mise/colors.test.ts", "apps/web/.mise/lib/colors.ts"],
    ["apps/api/tests/unit/links.test.ts", "apps/api/src/links.ts"],
    ["tools/manage/tests/unit/storage.test.ts", "tools/manage/src/storage.ts"],
    ["tools/manage/tests/unit/page/App.test.ts", "tools/manage/src/page/App.tsx"],
    ["packages/icons/tests/unit/render.test.ts", "packages/icons/src/render.ts"],
    ["infra/tests/unit/ts/plan-check.test.ts", "infra/.mise/lib/plan-check.ts"],
    [".github/tests/unit/scripts/release.test.ts", ".github/scripts/release.mjs"],
    [".mise/tests/unit/repo/scan.test.ts", ".mise/tasks/repo/scan"],
    [".mise/tests/unit/repo/lib/act.test.ts", ".mise/tasks/repo/lib/act.ts"],
    [".mise/tests/unit/lib/verb.test.ts", ".mise/lib/verb.sh"],
  ])("%s may mirror %s", (file, source) => {
    expect(mirrorsOf(file)).toContain(source);
  });

  test("a rules test mirrors nothing, and a non-unit file has no candidates", () => {
    expect(mirrorsOf("apps/web/tests/unit/source/pages.test.ts")).toBeUndefined();
    expect(mirrorsOf(".mise/tests/unit/rules/imports.test.ts")).toBeUndefined();
    expect(mirrorsOf(".github/tests/unit/uses.test.ts")).toBeUndefined();
    expect(mirrorsOf("apps/web/tests/integration/site-pages.test.ts")).toEqual([]);
    expect(mirrorsOf("docs/a.test.ts")).toEqual([]);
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
      "builds a content record by hand: use a builder from apps/web/tests/helpers/builders.ts",
    ],
    [
      "a hand-built record",
      "tests/unit/a.test.ts",
      `${HEADER}const r = [\n  {\n    slug: "a",\n    title: "A" }];\n`,
      "builds a content record by hand: use a builder from apps/web/tests/helpers/builders.ts",
    ],
    [
      "a builder's own file",
      "apps/web/tests/helpers/builders.ts",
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
    "apps/web/src/scripts/%s.ts has a unit test file",
    (name) => {
      expect(existsSync(`apps/web/tests/unit/scripts/${name}.test.ts`)).toBe(true);
    },
  );
});
