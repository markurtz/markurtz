// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// repo:test in a real git repo with its tools faked: which Vitest projects a type and level run
// and with what tags, when the workflows run in act (never at smoke, never in CI, in full from
// regression on, and with --changed only when a workflow file changed), and how the links are
// checked (offline, or with the network at weekly).
import { describe, expect, test } from "vitest";
import { writeIn } from "@markurtz/testing/fs";
import { taskRepo } from "../../helpers/task-repo";

const TASK = ".mise/tasks/repo/test";
const FILES = {
  "README.md": "A guide.\n",
  "post.mdx": "A post.\n",
  ".github/workflows/ci.yml": "on: push\n",
};
const TOOLS = { pnpm: 0, node: 0, lychee: 0 };
const SANITY = "(smoke || sanity || on_pr) && !(on_main || on_nightly || on_weekly)";
const VITEST = "exec vitest run --passWithNoTests";
const ACT = ".mise/tasks/repo/lib/act.ts";
const LYCHEE = "--config .config/lychee.toml --no-progress";

describe("repo:test", { tags: ["sanity"] }, () => {
  test("with no type or level: every project at sanity, act's plan, and the links offline", () => {
    const { run, asked } = taskRepo(TASK, FILES, TOOLS);
    const all = run({ CI: "" });
    expect(all.code).toBe(0);
    expect(asked("pnpm")).toEqual([
      `${VITEST} --project github --tagsFilter ${SANITY}`,
      `${VITEST} --project mise --tagsFilter ${SANITY}`,
      `${VITEST} --project integration --tagsFilter ${SANITY}`,
    ]);
    expect(asked("node")).toEqual([ACT]);
    expect(asked("lychee")).toEqual([`${LYCHEE} --offline README.md`]);
    expect(all.out).toContain("-- repo: workflows (sanity)");
  });

  test("--unit runs only the unit projects, and --cov both at once over every test", () => {
    const unit = taskRepo(TASK, FILES, TOOLS);
    unit.run({ usage_unit: "true", usage_regression: "true" });
    expect(unit.asked("pnpm")).toEqual([
      `${VITEST} --project github --tagsFilter !(on_nightly || on_weekly)`,
      `${VITEST} --project mise --tagsFilter !(on_nightly || on_weekly)`,
    ]);
    expect(unit.asked("node")).toEqual([]);
    expect(unit.asked("lychee")).toEqual([]);
    const cov = taskRepo(TASK, FILES, TOOLS);
    cov.run({ usage_unit: "true", usage_cov: "true" });
    expect(cov.asked("pnpm")).toEqual([`${VITEST} --project github --project mise --coverage`]);
  });

  test("--int at smoke runs the integration tests alone: no act, no links", () => {
    const { run, asked } = taskRepo(TASK, FILES, TOOLS);
    run({ usage_int: "true", usage_smoke: "true", CI: "" });
    expect(asked("pnpm")).toEqual([
      `${VITEST} --project integration --tagsFilter smoke && !(on_main || on_nightly || on_weekly)`,
    ]);
    expect(asked("node")).toEqual([]);
    expect(asked("lychee")).toEqual([]);
  });

  test.each([["usage_regression"], ["usage_nightly"], ["usage_weekly"]])(
    "from regression on act runs every stage (%s)",
    (level) => {
      const { run, asked } = taskRepo(TASK, FILES, TOOLS);
      run({ usage_int: "true", [level]: "true", CI: "" });
      expect(asked("node")).toEqual([`${ACT} --full`]);
    },
  );

  test("weekly runs every test and checks the links with the network", () => {
    const { run, asked } = taskRepo(TASK, FILES, TOOLS);
    run({ usage_int: "true", usage_weekly: "true", CI: "" });
    expect(asked("pnpm")).toEqual([`${VITEST} --project integration`]);
    expect(asked("lychee")).toEqual([`${LYCHEE} --cache README.md`]);
  });

  test("in CI the workflows run for real, so act is left out and the links still run", () => {
    const { run, asked } = taskRepo(TASK, FILES, TOOLS);
    run({ usage_int: "true", CI: "true" });
    expect(asked("node")).toEqual([]);
    expect(asked("lychee")).toHaveLength(1);
  });

  test("--changed runs act only when a workflow file changed, and checks only changed guides", () => {
    const quiet = taskRepo(TASK, FILES, TOOLS);
    writeIn(quiet.dir, "README.md", "A longer guide.\n");
    quiet.run({ usage_int: "true", usage_changed: "true", CI: "" });
    expect(quiet.asked("pnpm")).toEqual([
      `${VITEST} --project integration --tagsFilter ${SANITY} --changed`,
    ]);
    expect(quiet.asked("node")).toEqual([]);
    expect(quiet.asked("lychee")).toEqual([`${LYCHEE} --offline README.md`]);
    const workflow = taskRepo(TASK, FILES, TOOLS);
    writeIn(workflow.dir, ".github/workflows/ci.yml", "on: pull_request\n");
    workflow.run({ usage_int: "true", usage_changed: "true", CI: "" });
    expect(workflow.asked("node")).toEqual([ACT]);
    expect(workflow.asked("lychee")).toEqual([]);
    // act runs through its helpers, so a change to any of these runs it too.
    for (const helper of ["act", "egress-proxy", "shell", "time-limit"]) {
      const changed = taskRepo(TASK, FILES, TOOLS);
      writeIn(changed.dir, `.mise/tasks/repo/lib/${helper}.ts`, "export {};\n");
      changed.run({ usage_int: "true", usage_changed: "true", CI: "" });
      expect({ helper, ran: changed.asked("node") }).toEqual({ helper, ran: [ACT] });
    }
  });

  test("a failed step fails the task, after the steps behind it ran", () => {
    const { run, asked } = taskRepo(TASK, FILES, { ...TOOLS, pnpm: 1 });
    expect(run({ CI: "" }).code).toBe(1);
    expect(asked("lychee")).toHaveLength(1);
  });
});
