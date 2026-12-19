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

  test("a --block that names no project fails, naming the ones there are", () => {
    const run = runTask(
      TASK,
      { mise: { out: LISTING } },
      { env: { usage_block: "repo wbe" }, args: ["task"], shell: BASH },
    );
    expect(run.code).toBe(2);
    expect(run.stderr).toContain("error: --block wbe names no project; one of: apps icons");
    expect(readIn(run.dir, "mise.log")).toBe("tasks ls --all --no-header\n");
  });

  test("a project named twice, or with its group, runs once", () => {
    const run = runTask(
      TASK,
      { mise: { out: LISTING } },
      { env: { usage_block: "icons packages icons" }, args: ["task"], shell: BASH },
    );
    expect(run.code).toBe(0);
    expect(readIn(run.dir, "mise.log").split("\n").slice(1)).toEqual([
      "run --quiet //packages/icons:task",
      "run --quiet //packages/tokens:task",
      "",
    ]);
  });

  test("a --block with no task for the verb fails, rather than running nothing", () => {
    const run = runTask(
      TASK,
      { mise: { out: LISTING } },
      { env: { usage_block: "web icons" }, args: ["other"], shell: BASH },
    );
    expect(run.code).toBe(2);
    expect(run.stderr).toBe("error: --block icons has no other task\n");
    expect(readIn(run.dir, "mise.log")).toBe("tasks ls --all --no-header\n");
  });

  test("serve --block media says how the media app starts", () => {
    const run = runTask(
      TASK,
      { mise: { out: "//apps/web:serve  The site\n//tools/media:test  Its tests" } },
      { env: { usage_block: "media" }, args: ["serve"], shell: BASH },
    );
    expect(run.code).toBe(2);
    expect(run.stderr).toBe(
      "error: --block media has no serve task: the media app starts with `media`\n",
    );
  });

  test("a SARIF folder is passed on in full, since each project runs in its own folder", () => {
    const run = runTask(
      TASK,
      { mise: { out: "//:repo:task  The repo's" } },
      { env: { usage_sarif_dir: "sarif" }, args: ["task"], shell: BASH },
    );
    expect(readIn(run.dir, "mise.log")).toContain(
      `run --quiet //:repo:task --sarif-dir ${run.dir}/sarif`,
    );
  });

  test("serve serves the site unless told otherwise, and named servers run side by side", () => {
    const servers = [
      "//apps/api:serve   The Worker",
      "//apps/web:serve   The site",
      "//apps/web:build   Another verb",
    ].join("\n");
    const site = runTask(TASK, { mise: { out: servers } }, { args: ["serve"], shell: BASH });
    expect(site.code).toBe(0);
    expect(readIn(site.dir, "mise.log").split("\n").slice(1)).toEqual([
      "run --quiet //apps/web:serve",
      "",
    ]);
    const both = runTask(
      TASK,
      { mise: { out: servers } },
      { env: { usage_block: "api web" }, args: ["serve"], shell: BASH },
    );
    expect(both.code).toBe(0);
    expect(readIn(both.dir, "mise.log").split("\n").slice(1).toSorted()).toEqual([
      "",
      "run --quiet //apps/api:serve",
      "run --quiet //apps/web:serve",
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
