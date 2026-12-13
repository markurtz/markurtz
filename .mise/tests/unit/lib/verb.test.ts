// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// The root verb runner under macOS's Bash 3.2: with no block to run it does nothing and passes,
// and it runs each project's task, or the named ones', with the verb's flags.
import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { readIn } from "@markurtz/testing/fs";
import { runTask } from "@markurtz/testing/shell";

const TASK = ".mise/lib/verb.sh";
const BASH = existsSync("/bin/bash") ? "/bin/bash" : "bash";

describe("verb.sh", { tags: ["sanity"] }, () => {
  test("with no block to run, does nothing and passes", () => {
    const run = runTask(
      TASK,
      { mise: { out: "" } },
      { env: { usage_check: "true" }, args: ["task"], shell: BASH },
    );
    expect(run.stderr).toBe("");
    expect(run.code).toBe(0);
  });

  /** mise's task list: the root's own verb, the repo's, two packages', the site's, another verb. */
  const LISTING = [
    "//:task            Every project's task",
    "//:repo:task       The repo's",
    "//apps/web:task    The site's",
    "//packages/icons:task   The icons'",
    "//packages/tokens:task  The tokens'",
    "//apps/web:other   Another verb",
  ].join("\n");

  test("runs every project's task, never the root's own, with the verb's flags", () => {
    const run = runTask(
      TASK,
      { mise: { out: LISTING } },
      { env: { usage_check: "true" }, args: ["task"], shell: BASH },
    );
    expect(run.code).toBe(0);
    expect(readIn(run.dir, "mise.log")).toBe(
      [
        "tasks ls --all --no-header",
        "run --quiet //:repo:task --check",
        "run --quiet //apps/web:task --check",
        "run --quiet //packages/icons:task --check",
        "run --quiet //packages/tokens:task --check",
        "",
      ].join("\n"),
    );
  });

  test("runs the named blocks and groups, with typed paths made full", () => {
    const run = runTask(
      TASK,
      { mise: { out: LISTING } },
      {
        env: { usage_block: "repo packages", usage_paths: "a.md /b.md" },
        args: ["task"],
        shell: BASH,
      },
    );
    expect(run.code).toBe(0);
    expect(readIn(run.dir, "mise.log").split("\n").slice(1)).toEqual([
      `run --quiet //:repo:task -- ${run.dir}/a.md /b.md`,
      `run --quiet //packages/icons:task -- ${run.dir}/a.md /b.md`,
      `run --quiet //packages/tokens:task -- ${run.dir}/a.md /b.md`,
      "",
    ]);
  });

  test("fails when a project's task fails, after running the rest", () => {
    const run = runTask(
      TASK,
      { mise: { out: "//:repo:task  The repo's", code: 1 } },
      { args: ["task"], shell: BASH },
    );
    expect(run.code).toBe(1);
  });
});
