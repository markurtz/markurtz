// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The mise tasks run as a person runs them, in a temp copy of the repo with one commit: the list
// of tasks is the agreed one, a verb reaches its projects with its flags and paths, --changed takes
// only the files that differ, and a project's failure fails the verb. The tests share one copy
// and remove what they add; only the --changed test, which commits, has a copy of its own.
// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, onTestFinished, test } from "vitest";
import { readIn, repoCopy, writeIn } from "@markurtz/testing/fs";

/** The nine verbs, at the root. */
const VERBS = ["build", "check", "clean", "format", "lint", "scan", "serve", "setup", "test"];
/** The verbs every TypeScript package has. */
const PACKAGE = ["clean", "format", "lint", "scan", "setup", "test"];
/**
 * Each project's tasks, by its folder ("" for the root's own): verbs, and the few named for what
 * only that project does. The root's node and repo tasks are the repo's own, and the shared
 * helpers every TypeScript project calls.
 */
const PROJECTS: Record<string, string[]> = {
  "": VERBS,
  "apps/api": ["build", "clean", "format", "lint", "scan", "serve", "setup", "test"],
  "apps/web": ["build", "clean", "format", "lint", "scan", "serve", "setup", "test"],
  infra: ["apply", "build", "clean", "format", "lint", "plan", "scan", "setup", "test"],
  "packages/icons": PACKAGE,
  "packages/media-contract": PACKAGE,
  "packages/content": PACKAGE,
  "packages/testing": PACKAGE,
  "packages/tokens": PACKAGE,
  tests: ["clean", "format", "lint", "scan", "setup", "test"],
  "tools/manage": ["clean", "format", "lint", "scan", "setup", "test"],
};
/** The root's own tasks besides its verbs. */
const ROOT_TASKS: Record<string, string[]> = {
  node: ["clean", "format", "lint", "scan", "setup"],
  repo: ["clean", "format", "lint", "scan", "setup", "test"],
};
/** A TypeScript file oxfmt would rewrite, and what it becomes. */
const MESSY = "export   const a = {b:1}\n";
const TIDY = "export const a = { b: 1 };\n";

/** A copy of the repo with everything committed, and mise run in it. */
const taskRepo = (into?: string) => {
  const dir = repoCopy(undefined, into);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "start");
  const mise = (...args: string[]) => {
    // A run inside another mise task would read that task's own flags and name.
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => !name.startsWith("usage_") && name !== "TASK_BLOCK",
      ),
    );
    const run = spawnSync("mise", args, {
      cwd: dir,
      encoding: "utf8",
      env: { ...env, MISE_TRUSTED_CONFIG_PATHS: dir },
    });
    return { status: run.status, text: `${run.stdout}${run.stderr}`, out: run.stdout };
  };
  return { dir, git, mise };
};

describe("the mise tasks", { tags: ["sanity"] }, () => {
  let shared = undefined as unknown as ReturnType<typeof taskRepo>;
  beforeAll(() => {
    shared = taskRepo(realpathSync(mkdtempSync(join(tmpdir(), "markurtz-test-"))));
  });
  afterAll(() => rmSync(shared.dir, { recursive: true, force: true }));

  /** Writes a file into the shared copy for one test. */
  const add = (path: string, text: string): void => {
    writeIn(shared.dir, path, text);
    onTestFinished(() => rmSync(join(shared.dir, path), { force: true }));
  };

  test("are the agreed list, no more and no less", () => {
    const { mise } = shared;
    const listed = mise("tasks", "ls", "--all", "--hidden", "--no-header")
      .out.split("\n")
      .map((line) => line.split(/\s/)[0] as string)
      .filter(Boolean);
    const agreed = [
      ...Object.entries(PROJECTS).flatMap(([dir, tasks]) => tasks.map((t) => `//${dir}:${t}`)),
      ...Object.entries(ROOT_TASKS).flatMap(([name, tasks]) => tasks.map((t) => `//:${name}:${t}`)),
    ];
    expect(listed.toSorted()).toEqual(agreed.toSorted());
  });

  test("format --changed rewrites a changed file and leaves the rest alone", () => {
    const { dir, git, mise } = taskRepo();
    writeIn(dir, "packages/tokens/src/old.ts", MESSY);
    git("add", "-A");
    git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "old");
    writeIn(dir, "packages/tokens/src/new.ts", MESSY);
    git("add", "-A");
    const check = mise("run", "format", "--check", "--changed", "--block", "tokens");
    expect(check).toMatchObject({ status: 1 });
    expect(check.text).toContain("packages/tokens/src/new.ts");
    expect(check.text).not.toContain("packages/tokens/src/old.ts");
    expect(readIn(dir, "packages/tokens/src/new.ts")).toBe(MESSY);
    const write = mise("run", "format", "--changed", "--block", "tokens");
    expect(write).toMatchObject({ status: 0 });
    expect(readIn(dir, "packages/tokens/src/new.ts")).toBe(TIDY);
    expect(readIn(dir, "packages/tokens/src/old.ts")).toBe(MESSY);
  });

  test("lint fails on a broken file, and passes once it is fixed", () => {
    const { mise } = shared;
    const broken = "export const f = (): number => {\n  debugger;\n  return 1;\n};\n";
    add("packages/tokens/src/broken.ts", broken);
    const lint = () => mise("run", "lint", "--block", "tokens", "packages/tokens/src/broken.ts");
    const bad = lint();
    expect(bad).toMatchObject({ status: 1 });
    expect(bad.text).toContain("no-debugger");
    add("packages/tokens/src/broken.ts", broken.replace("  debugger;\n", ""));
    const good = lint();
    expect(good).toMatchObject({ status: 0 });
  });

  test("one project's failure fails the verb, and the next project still runs", () => {
    const { mise } = shared;
    add("packages/tokens/src/messy.ts", MESSY);
    const run = mise(
      "run",
      "format",
      "--check",
      "--block",
      "tokens",
      "--block",
      "manage",
      "packages/tokens/src/messy.ts",
      "tools/manage/src",
    );
    expect(run).toMatchObject({ status: 1 });
    expect(run.text).toContain("-- tokens: oxfmt");
    expect(run.text).toContain("-- manage: oxfmt");
    expect(run.text).toContain("packages/tokens/src/messy.ts");
  });
});
