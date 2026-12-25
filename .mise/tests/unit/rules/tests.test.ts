// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The test layout lint: every file under a tests/ folder sits in a tier, every unit test mirrors
// one source file (or is a rules test in a source/ or rules/ folder), and no test builds content by
// hand. Tags are checked as each test runs (packages/testing/src/tags.ts).
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { HEADER_LINE, layoutProblem, mirrorsOf, textProblem } from "../../helpers/layout";
import { trackedFiles } from "../../helpers/tracked";
import { tagProblem } from "@markurtz/testing/tags";

/**
 * Every tracked or new file under a tests/ folder, and every test file wherever it sits (one
 * outside every tests/ folder breaks the layout).
 */
const TEST_FILES = trackedFiles(
  "tests/*",
  "apps/*/tests/*",
  "packages/*/tests/*",
  "tools/*/tests/*",
  "infra/tests/*",
  ".github/tests/*",
  ".mise/tests/*",
  "*.test.ts",
  "*.spec.ts",
);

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
    ["tools/manage/tests/e2e/site.test.ts", undefined],
    ["tools/manage/tests/e2e/site.spec.ts", "is not a .test.ts file (Vitest)"],
    ["infra/tests/e2e/domains.test.ts", undefined],
    ["infra/tests/e2e/domains.spec.ts", "is not a .test.ts file (Vitest)"],
    ["apps/web/src/lib/html.test.ts", "sits outside every tests/ folder"],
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
    ["apps/web/tests/unit/mise/build.test.ts", "apps/web/.mise/tasks/build"],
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
      "a hand-built record on one line",
      "tests/unit/a.test.ts",
      `${HEADER}const r = [{ slug: ${JSON.stringify("a")}, title: "A" }];\n`,
      "builds a content record by hand: use a builder from apps/web/tests/helpers/builders.ts",
    ],
    [
      "a builder's overrides",
      "tests/unit/a.test.ts",
      `${HEADER}buildWork({\n  slug: "a",\n  title: "A" });\n`,
      undefined,
    ],
    [
      "a builder's overrides that open on the next line",
      "tests/unit/a.test.ts",
      `${HEADER}buildWork(\n  {\n    slug: "a",\n    title: "A" },\n);\n`,
      undefined,
    ],
  ])("%s", (_, file, text, problem) => {
    expect(textProblem(file, text)).toBe(problem);
  });
});

/**
 * Unit tests that mirror no source file yet. Each leaves this list when it is renamed after the
 * file it tests, merged into that file's test, or moved to a source/ or rules/ folder; nothing is
 * added to it.
 */
const MIRRORS_NOTHING_YET: ReadonlySet<string> = new Set([
  "apps/web/tests/unit/components/Icon.test.ts",
  "apps/web/tests/unit/components/hdr.test.ts",
  "apps/web/tests/unit/lib/blog-lists.test.ts",
  "apps/web/tests/unit/lib/content/private.test.ts",
  "apps/web/tests/unit/lib/content/projects.test.ts",
  "apps/web/tests/unit/scripts/clients/layout.test.ts",
  "apps/web/tests/unit/scripts/refit.test.ts",
  "tools/manage/tests/unit/app/albums/held-routes.test.ts",
  "tools/manage/tests/unit/app/places/reader.test.ts",
  "tools/manage/tests/unit/app/sync/page.test.ts",
  "tools/manage/tests/unit/catalog/clients.test.ts",
  "tools/manage/tests/unit/catalog/jobs.test.ts",
  "tools/manage/tests/unit/catalog/parts.test.ts",
  "tools/manage/tests/unit/meta/gazetteer.test.ts",
  "tools/manage/tests/unit/meta/jobs.test.ts",
  "tools/manage/tests/unit/site/address.test.ts",
  "tools/manage/tests/unit/site/live.test.ts",
  "tools/manage/tests/unit/site/panel/dock.test.ts",
  "tools/manage/tests/unit/site/panel/life/offline.test.ts",
  "tools/manage/tests/unit/site/panel/pictures/cells.test.ts",
  "tools/manage/tests/unit/site/panel/pictures/tags.test.ts",
  "tools/manage/tests/unit/site/panel/places/gps-kept.test.ts",
  "tools/manage/tests/unit/site/panel/places/sample.test.ts",
  "tools/manage/tests/unit/site/panel/sections.test.ts",
  "tools/manage/tests/unit/site/panel/structure/entries.test.ts",
  "tools/manage/tests/unit/site/panel/styles.test.ts",
  "tools/manage/tests/unit/site/staging.test.ts",
  "tools/manage/tests/unit/sync/clean.test.ts",
  "tools/manage/tests/unit/sync/color.test.ts",
  "tools/manage/tests/unit/sync/image.test.ts",
  "tools/manage/tests/unit/sync/jobs.test.ts",
  "tools/manage/tests/unit/sync/kinds.test.ts",
  "tools/manage/tests/unit/sync/print.test.ts",
]);

/** Tests that still build a content record by hand; each leaves this list when it uses a builder. */
const HAND_BUILT_YET: ReadonlySet<string> = new Set([
  "apps/web/tests/e2e/behaviors.spec.ts",
  "apps/web/tests/unit/pages/lab/experiments/[slug].test.ts",
  "apps/web/tests/unit/pages/lab/experiments/index.test.ts",
  "apps/web/tests/unit/scripts/cook.test.ts",
]);

/** The source files a unit test could mirror when none of them exists, or nothing. */
const unmatched = (file: string): string[] => {
  const sources = mirrorsOf(file) ?? [];
  return sources.length > 0 && !sources.some((s) => existsSync(s)) ? sources : [];
};

describe("every test file", { tags: ["smoke"] }, () => {
  test("the list covers every project's tests", () => {
    for (const folder of [
      "tests/",
      "apps/web/tests/",
      "apps/api/tests/",
      "packages/tokens/tests/",
      "tools/manage/tests/",
      "infra/tests/",
      ".github/tests/",
      ".mise/tests/",
    ])
      expect(TEST_FILES.some((f) => f.startsWith(folder))).toBe(true);
  });

  test.each(TEST_FILES)("%s sits in the layout and follows the file rules", (file) => {
    expect(layoutProblem(file)).toBeUndefined();
    const text = file.endsWith(".ts") ? readFileSync(file, "utf8") : undefined;
    expect(
      text === undefined || HAND_BUILT_YET.has(file) ? undefined : textProblem(file, text),
    ).toBeUndefined();
    // A unit test with no source file to mirror shows the files it could mirror.
    expect(MIRRORS_NOTHING_YET.has(file) ? [] : unmatched(file)).toEqual([]);
  });

  test("a file on a not-yet list still breaks its rule", () => {
    expect([...MIRRORS_NOTHING_YET].filter((f) => unmatched(f).length === 0)).toEqual([]);
    expect(
      [...HAND_BUILT_YET].filter(
        (f) => !existsSync(f) || textProblem(f, readFileSync(f, "utf8")) === undefined,
      ),
    ).toEqual([]);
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

/** The site's client scripts with no unit test yet; each leaves this list when it gets one. */
const UNTESTED_YET: ReadonlySet<string> = new Set([
  "apps/web/src/scripts/art/art-subjects.ts",
  "apps/web/src/scripts/clients/map.ts",
]);

/** Whether a client script has a unit test file, run in Node or in the browser. */
const tested = (script: string): boolean => {
  const base = script.replace("apps/web/src/", "apps/web/tests/unit/").replace(/\.ts$/, "");
  return existsSync(`${base}.test.ts`) || existsSync(`${base}.browser.test.ts`);
};

describe("the client scripts' own tests", { tags: ["sanity"] }, () => {
  const scripts = trackedFiles("apps/web/src/scripts/*").filter((f) => f.endsWith(".ts"));
  test("every script in apps/web/src/scripts/ has a unit test file", () => {
    expect(scripts.length).toBeGreaterThan(30);
    expect(scripts.filter((f) => !tested(f) && !UNTESTED_YET.has(f))).toEqual([]);
  });

  test("a script on the not-yet list still has none", () => {
    expect([...UNTESTED_YET].filter((f) => tested(f) || !scripts.includes(f))).toEqual([]);
  });
});
