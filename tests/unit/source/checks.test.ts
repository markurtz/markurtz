// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// test-pass N-094: every automatic check in the settled plans (markurtz-plans, read 10 December
// 2026) has a test that names it, as "<plan> N-xxx" in a title. A check that is a whole run, or
// lives outside this repo, is listed with where it is checked instead. A new plan's checks are
// added here when it settles.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

/** Each check and the test file that names it. */
const NAMED: readonly (readonly [check: string, file: string])[] = [
  ["0.1.0-fixes N-081", "tests/unit/source/repo.test.ts"],
  ["0.1.0-fixes N-082", "tests/unit/source/repo.test.ts"],
  ["content-copy N-090", "tests/integration/release-held.test.ts"],
  ["content-copy N-090", "tests/unit/lib/held.test.ts"],
  ["launch N-091", "tests/integration/site-pages.test.ts"],
  ["launch N-091", "tests/integration/site-files.test.ts"],
  ["launch N-092", "tests/unit/source/repo.test.ts"],
  ["media N-090", "tests/unit/tasks/web/lib/media.test.ts"],
  ["media N-090", "tests/integration/helpers.test.ts"],
  ["media N-091", "tests/unit/lib/og.test.ts"],
  ["media N-092", "tests/e2e/behaviors.spec.ts"],
  ["media N-094", "tests/unit/tasks/web/lib/media.test.ts"],
  ["media N-095", "tests/unit/tasks/web/lib/media.test.ts"],
  ["media N-096", "tests/unit/tasks/web/lib/media.test.ts"],
  ["media N-097", "tests/unit/tasks/web/lib/media.test.ts"],
  ["media N-097", "tests/integration/helpers.test.ts"],
  ["media N-098", "tests/unit/tasks/web/lib/media.test.ts"],
  ["media N-099", "tests/unit/tasks/web/lib/media.test.ts"],
  ["media N-100", "tests/unit/lib/media-files.test.ts"],
  ["media N-100", "tests/integration/site-media.test.ts"],
  ["media N-101", "tests/unit/tasks/web/lib/media.test.ts"],
  ["media N-101", "tests/unit/lib/content/schema.test.ts"],
  ["media N-101", "tests/unit/components/Img.test.ts"],
  ["media N-101", "tests/integration/site-media.test.ts"],
  ["photo-tags N-090", "tests/unit/lib/content/schema.test.ts"],
  ["photo-tags N-091", "tests/unit/tasks/web/lib/media.test.ts"],
  ["photo-tags N-092", "tests/unit/tasks/web/lib/media.test.ts"],
  ["photo-tags N-093", "tests/unit/lib/studio.test.ts"],
  ["photo-tags N-094", "tests/unit/tasks/web/lib/media.test.ts"],
  ["site-source N-090", "tests/integration/site-pages.test.ts"],
  ["site-source N-090", "tests/e2e/pages.spec.ts"],
  ["site-source N-091", "tests/unit/source/repo.test.ts"],
  ["site-source N-092", "tests/integration/site-pages.test.ts"],
  ["site-source N-092", "tests/integration/site-files.test.ts"],
  ["site-source N-093", "tests/unit/source/tests.test.ts"],
  ["site-text-review N-091", "tests/integration/site-media.test.ts"],
  ["style-pass N-090", "tests/unit/tasks/web/lib/colors.test.ts"],
  ["style-pass N-091", "tests/unit/tasks/web/lib/colors.test.ts"],
  ["style-pass N-092", "tests/unit/tasks/web/lib/dead-styles.test.ts"],
  ["style-pass N-093", "tests/unit/source/styles.test.ts"],
  ["test-pass N-092", "tests/e2e/pages.spec.ts"],
  ["test-pass N-093", "tests/unit/source/components.test.ts"],
  ["test-pass N-094", "tests/unit/source/checks.test.ts"],
  ["test-pass N-095", "tests/integration/helpers.test.ts"],
  ["test-pass N-097", "tests/unit/source/tests.test.ts"],
  ["test-pass N-099", "tests/unit/source/tests.test.ts"],
];

/** Checks that are a whole run or live elsewhere, and where each is checked. */
export const ELSEWHERE: Readonly<Record<string, string>> = {
  "0.1.0-audit N-136": "the plans repo's own generator, on its research nodes",
  "content-copy N-098": "a one-time comparison when the copy moved, not a lasting rule",
  "repo-identity N-090": "`mise run lint` passing in CI",
  "style-pass N-095": "every run of the suite",
  "test-pass N-090": "`web:test --unit --cov` passing in CI",
  "test-pass N-091": "`web:test --int` passing in CI",
};

describe("the plans' automatic checks (test-pass N-094)", { tags: ["sanity"] }, () => {
  test.each(NAMED)("%s is named in %s", (check, file) => {
    expect(readFileSync(file, "utf8")).toContain(check);
  });

  test("no check is both named in a test and listed as checked elsewhere", () => {
    expect(NAMED.filter(([check]) => check in ELSEWHERE)).toEqual([]);
  });
});
