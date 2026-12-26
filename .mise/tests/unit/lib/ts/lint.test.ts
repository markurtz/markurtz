// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// ts:lint in a real git repo: the project's scripts go to the root's linter by full path, then
// its types are checked, with astro check in an Astro project and tsc for each tsconfig
// otherwise; with --changed and nothing changed here, nothing runs.
import { describe, expect, test } from "vitest";
import { writeIn } from "@markurtz/testing/fs";
import { taskRepo } from "../../../helpers/task-repo";

const TASK = ".mise/lib/ts/lint.sh";
const TOOLS = { mise: 0, pnpm: 0 };

describe("ts:lint", { tags: ["sanity"] }, () => {
  test("lints its scripts, then type-checks each tsconfig it has", () => {
    const files = { "src/a.ts": "", "tsconfig.json": "{}", "tests/tsconfig.json": "{}" };
    const { dir, run, asked } = taskRepo(TASK, files, TOOLS);
    const lint = run();
    expect(lint.code).toBe(0);
    expect(asked("mise")).toEqual([`run --quiet //:node:lint -- ${dir}/src/a.ts`]);
    expect(asked("pnpm")).toEqual([
      "exec tsc --noEmit -p tsconfig.json",
      "exec tsc --noEmit -p tests/tsconfig.json",
    ]);
    expect(lint.out).toContain("-- repo: types (tests/tsconfig.json)");
  });

  test("an Astro project is checked with astro check, which reads its .astro files", () => {
    const files = { "src/a.astro": "", "astro.config.mjs": "", "tsconfig.json": "{}" };
    const { run, asked } = taskRepo(TASK, files, TOOLS);
    expect(run().code).toBe(0);
    expect(asked("pnpm")).toEqual(["exec astro check --minimumSeverity warning"]);
  });

  test("a failed lint still checks the types, and fails the task", () => {
    const { run, asked } = taskRepo(
      TASK,
      { "a.ts": "", "tsconfig.json": "{}" },
      { mise: 1, pnpm: 0 },
    );
    expect(run().code).toBe(1);
    expect(asked("pnpm")).toHaveLength(1);
  });

  test("--changed with nothing changed here runs nothing; a changed tsconfig checks the types", () => {
    const { dir, run, asked } = taskRepo(TASK, { "a.ts": "", "tsconfig.json": "{}" }, TOOLS);
    expect(run({ usage_changed: "true" }).code).toBe(0);
    expect(asked("mise")).toEqual([]);
    expect(asked("pnpm")).toEqual([]);
    writeIn(dir, "tsconfig.json", '{ "a": 1 }');
    expect(run({ usage_changed: "true" }).code).toBe(0);
    expect(asked("mise")).toEqual([]);
    expect(asked("pnpm")).toEqual(["exec tsc --noEmit -p tsconfig.json"]);
  });
});
