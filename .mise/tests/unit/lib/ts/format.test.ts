// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// ts:format in a real git repo: a project's scripts, styles, Astro and HTML files go to the
// root's formatter by their full paths, --check is passed on, and with none of them it runs
// nothing.
import { describe, expect, test } from "vitest";
import { taskRepo } from "../../../helpers/task-repo";

const TASK = ".mise/lib/ts/format.sh";
const FILES = { "src/a.ts": "", "src/b.astro": "", "src/c.css": "", "data.json": "{}", "x.md": "" };

describe("ts:format", { tags: ["sanity"] }, () => {
  test("hands its own file types to the root's formatter, by full path", () => {
    const { dir, run, asked } = taskRepo(TASK, FILES, { mise: 0 });
    expect(run().code).toBe(0);
    expect(asked("mise")).toEqual([
      `run --quiet //:node:format -- ${dir}/src/a.ts ${dir}/src/b.astro ${dir}/src/c.css`,
    ]);
  });

  test("--check is passed on, and a failed format fails the task", () => {
    const { dir, run, asked } = taskRepo(TASK, { "a.html": "" }, { mise: 1 });
    expect(run({ usage_check: "true" }).code).toBe(1);
    expect(asked("mise")).toEqual([`run --quiet //:node:format --check -- ${dir}/a.html`]);
  });

  test("with nothing of its types it runs no formatter", () => {
    const { run, asked } = taskRepo(TASK, { "data.json": "{}" }, { mise: 0 });
    expect(run().code).toBe(0);
    expect(asked("mise")).toEqual([]);
  });
});
