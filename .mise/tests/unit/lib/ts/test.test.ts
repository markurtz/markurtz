// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// ts:test runs a project's unit tests at the level asked, its integration tests only where it
// has them, and with --cov every unit test whatever the level.
import { describe, expect, test } from "vitest";
import { taskRepo } from "../../../helpers/task-repo";

const TASK = ".mise/lib/ts/test.sh";
const VITEST = "exec vitest run --passWithNoTests";
const SANITY = "(smoke || sanity || on_pr) && !(on_main || on_nightly || on_weekly)";

describe("ts:test", { tags: ["sanity"] }, () => {
  test("with no type: unit, and integration only where the project has the folder", () => {
    const unit = taskRepo(TASK, { "tests/unit/a.test.ts": "" }, { pnpm: 0 });
    expect(unit.run().code).toBe(0);
    expect(unit.asked("pnpm")).toEqual([`${VITEST} --project unit --tagsFilter ${SANITY}`]);
    const both = taskRepo(TASK, { "tests/integration/a.test.ts": "" }, { pnpm: 0 });
    both.run({ usage_nightly: "true" });
    expect(both.asked("pnpm")).toEqual([
      `${VITEST} --project unit --tagsFilter !on_weekly`,
      `${VITEST} --project integration --tagsFilter !on_weekly`,
    ]);
  });

  test("--int alone skips the unit tests, and --e2e alone runs nothing here", () => {
    const int = taskRepo(TASK, { "tests/integration/a.test.ts": "" }, { pnpm: 0 });
    int.run({ usage_int: "true", usage_smoke: "true" });
    expect(int.asked("pnpm")).toEqual([
      `${VITEST} --project integration --tagsFilter smoke && !(on_main || on_nightly || on_weekly)`,
    ]);
    const e2e = taskRepo(TASK, { "tests/integration/a.test.ts": "" }, { pnpm: 0 });
    expect(e2e.run({ usage_e2e: "true" }).code).toBe(0);
    expect(e2e.asked("pnpm")).toEqual([]);
  });

  test("--cov counts every unit test, and --changed is passed on", () => {
    const cov = taskRepo(TASK, {}, { pnpm: 0 });
    cov.run({ usage_unit: "true", usage_cov: "true", usage_smoke: "true" });
    expect(cov.asked("pnpm")).toEqual([`${VITEST} --project unit --coverage`]);
    const changed = taskRepo(TASK, {}, { pnpm: 0 });
    changed.run({ usage_unit: "true", usage_weekly: "true", usage_changed: "true" });
    expect(changed.asked("pnpm")).toEqual([`${VITEST} --project unit --changed`]);
  });

  test("failed unit tests fail the task, after the integration tests ran", () => {
    const { run, asked } = taskRepo(TASK, { "tests/integration/a.test.ts": "" }, { pnpm: 1 });
    expect(run().code).toBe(1);
    expect(asked("pnpm")).toHaveLength(2);
  });
});
