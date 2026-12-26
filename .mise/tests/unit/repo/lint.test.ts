// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// repo:lint's lockfile checks: mise.lock is always checked, so a missing or stale one fails, and an
// actions.lock fails outright, since the workflows pin actions by SHA and its tool rewrites pins.
// In a real git repo: each per-file linter gets the files of its type, --changed only the ones
// that differ, the whole-repo checks run either way, and a gallery file in the repo fails.
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { readIn } from "@markurtz/testing/fs";
import { runTask, type Fake } from "@markurtz/testing/shell";
import { writeIn } from "@markurtz/testing/fs";
import { taskRepo } from "../../helpers/task-repo";

/** Every tool the task runs, passing. git lists no files, so the per-file linters don't run. */
const TOOLS: Record<string, Fake> = Object.fromEntries(
  [
    "git",
    "rumdl",
    "yamllint",
    "tombi",
    "shellcheck",
    "typos",
    "jactionlint",
    "mise",
    "reuse",
    "node",
    "pnpm",
    "lychee",
  ].map((name) => [name, {}]),
);

describe("repo:lint lockfiles", { tags: ["sanity"] }, () => {
  test("checks mise.lock every time, and passes without an actions.lock", () => {
    const run = runTask(".mise/tasks/repo/lint", TOOLS);
    expect(run.code).toBe(0);
    expect(readIn(run.dir, "mise.log")).toBe("lock --check\n");
  });

  test("fails when mise lock --check does, as with no mise.lock", () => {
    const run = runTask(".mise/tasks/repo/lint", { ...TOOLS, mise: { code: 1 } });
    expect(run.code).toBe(1);
  });

  test("fails on a committed actions.lock", () => {
    const run = runTask(".mise/tasks/repo/lint", TOOLS, {
      files: { ".github/workflows/actions.lock": "version: v0.0.3\n" },
    });
    expect(run.code).toBe(1);
    expect(run.stdout).toContain("-- repo: no actions.lock");
    expect(run.stderr).toContain("remove it; the workflows pin actions by SHA");
  });
});

const TASK = ".mise/tasks/repo/lint";
const FILES = {
  "README.md": "A guide.\n",
  // Only Markdown has links to check: a file of another kind is left alone.
  "post.mdx": "A post.\n",
  "ci.yml": "a: 1\n",
  "config.toml": "a = 1\n",
  "run.sh": "echo\n",
  ".github/scripts/helper.mjs": "export {};\n",
  "apps/web/src/a.ts": "export {};\n",
};
const PASSING = Object.fromEntries(
  Object.keys(TOOLS)
    .filter((t) => t !== "git")
    .map((t) => [t, 0]),
);

describe("repo:lint in a repo", { tags: ["sanity"] }, () => {
  test("each per-file linter gets its own files, and the whole-repo checks run", () => {
    const { run, asked } = taskRepo(TASK, FILES, PASSING);
    const lint = run();
    expect(lint.code).toBe(0);
    expect(asked("rumdl")).toEqual(["check --config .config/rumdl.toml README.md"]);
    expect(asked("yamllint")).toEqual(["--strict --config-file .config/yamllint.yaml ci.yml"]);
    expect(asked("tombi")).toEqual(["lint --offline -qq config.toml"]);
    expect(asked("shellcheck")).toEqual([
      "--external-sources .mise/lib/task.sh .mise/tasks/repo/lint run.sh",
    ]);
    expect(asked("lychee")).toEqual([
      "--config .config/lychee.toml --offline --no-progress README.md",
    ]);
    // The repo's own scripts: a project's sources are its own task's.
    expect(asked("mise")).toEqual([
      "lock --check",
      "run --quiet node:lint -- .github/scripts/helper.mjs",
    ]);
    expect(asked("typos")).toEqual(["--config .config/typos.toml"]);
    expect(asked("jactionlint")).toEqual(["--config-file .config/jactionlint.yaml"]);
    expect(asked("reuse")).toEqual(["lint --lines"]);
    expect(asked("pnpm")).toEqual(["exec tsc -p tsconfig.json"]);
  });

  test("--changed lints only the files that differ, and still runs the whole-repo checks", () => {
    const { dir, run, asked } = taskRepo(TASK, FILES, PASSING);
    writeIn(dir, "ci.yml", "a: 2\n");
    expect(run({ usage_changed: "true" }).code).toBe(0);
    expect(asked("yamllint")).toEqual(["--strict --config-file .config/yamllint.yaml ci.yml"]);
    expect(asked("rumdl")).toEqual([]);
    expect(asked("shellcheck")).toEqual([]);
    expect(asked("lychee")).toEqual([]);
    expect(asked("mise")).toEqual(["lock --check"]);
    expect(asked("typos")).toHaveLength(1);
    expect(asked("reuse")).toHaveLength(1);
  });

  test("a client gallery's file in the repo fails, committed or new", () => {
    const committed = taskRepo(TASK, { ...FILES, "clients/a/gallery.yaml": "a: 1\n" }, PASSING);
    const lint = committed.run();
    expect(lint.code).toBe(1);
    expect(lint.out).toContain("-- repo: no client galleries");
    const fresh = taskRepo(TASK, FILES, PASSING);
    writeIn(fresh.dir, "gallery.yml", "a: 1\n");
    expect(fresh.run().code).toBe(1);
  });

  test("a git that cannot list the files fails the gallery check, rather than passing it", () => {
    const { dir, run } = taskRepo(TASK, FILES, PASSING);
    // The real git for everything but the gallery check's own listing.
    writeIn(
      dir,
      "bin/git",
      [
        "#!/bin/bash",
        'if [ "$*" = "ls-files --cached --others --exclude-standard" ]; then exit 128; fi',
        'PATH="${PATH#*:}" exec git "$@"',
        "",
      ].join("\n"),
    );
    chmodSync(join(dir, "bin/git"), 0o755);
    const lint = run();
    expect(lint.code).toBe(1);
    expect(lint.out).toContain("-- repo: no client galleries");
  });

  test("a linter that fails fails the task, after every other check ran", () => {
    const { run, asked } = taskRepo(TASK, FILES, { ...PASSING, rumdl: 1 });
    expect(run().code).toBe(1);
    expect(asked("pnpm")).toHaveLength(1);
  });
});
