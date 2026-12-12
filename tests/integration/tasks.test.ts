// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// The mise tasks run as a person runs them, in a temp copy of the repo with one commit: the list
// of tasks is the agreed one, a verb reaches its blocks with its flags and paths, --changed takes
// only the files that differ, and a block's failure fails the verb.
// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import { describe, expect, test } from "vitest";
import { readIn, repoCopy, writeIn } from "../helpers/fs";

/** The nine verbs, at the root and, where a block has them, in each block. */
const VERBS = ["build", "check", "clean", "format", "lint", "scan", "serve", "setup", "test"];
/** Each block's tasks: verbs, and the few named for what only that block does. */
const BLOCKS: Record<string, string[]> = {
  api: ["build", "clean", "format", "lint", "scan", "serve", "setup", "test"],
  infra: ["apply", "build", "clean", "format", "lint", "plan", "scan", "setup", "test"],
  media: ["clean", "format", "gallery", "lint", "scan", "setup", "studio", "test"],
  node: ["clean", "format", "lint", "scan", "setup"],
  repo: ["clean", "format", "lint", "scan", "setup", "test"],
  web: ["build", "clean", "format", "lint", "scan", "serve", "setup", "test"],
};
/** A TypeScript file oxfmt would rewrite, and what it becomes. */
const MESSY = "export   const a = {b:1}\n";
const TIDY = "export const a = { b: 1 };\n";

/** A copy of the repo with everything committed, and mise run in it. */
const taskRepo = () => {
  const dir = repoCopy();
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "start");
  const mise = (...args: string[]) => {
    // A run inside another mise task would read that task's own flags.
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !name.startsWith("usage_")),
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
  test("are the agreed list, no more and no less", () => {
    const { mise } = taskRepo();
    const listed = mise("tasks", "ls", "--hidden", "--no-header")
      .out.split("\n")
      .map((line) => line.split(/\s/)[0] as string)
      .filter(Boolean);
    const agreed = [
      ...VERBS,
      ...Object.entries(BLOCKS).flatMap(([block, tasks]) => tasks.map((t) => `${block}:${t}`)),
    ];
    expect(listed.toSorted()).toEqual(agreed.toSorted());
  });

  test("format --changed rewrites a changed file and leaves the rest alone", () => {
    const { dir, git, mise } = taskRepo();
    writeIn(dir, "src/lib/old.ts", MESSY);
    git("add", "-A");
    git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "old");
    writeIn(dir, "src/lib/new.ts", MESSY);
    git("add", "-A");
    const check = mise("run", "format", "--check", "--changed", "--block", "node");
    expect(check).toMatchObject({ status: 1 });
    expect(check.text).toContain("src/lib/new.ts");
    expect(check.text).not.toContain("src/lib/old.ts");
    expect(readIn(dir, "src/lib/new.ts")).toBe(MESSY);
    const write = mise("run", "format", "--changed", "--block", "node");
    expect(write).toMatchObject({ status: 0 });
    expect(readIn(dir, "src/lib/new.ts")).toBe(TIDY);
    expect(readIn(dir, "src/lib/old.ts")).toBe(MESSY);
  });

  test("lint fails on a broken file, and passes once it is fixed", () => {
    const { dir, mise } = taskRepo();
    const broken = "export const f = (): number => {\n  debugger;\n  return 1;\n};\n";
    writeIn(dir, "src/lib/broken.ts", broken);
    const lint = () => mise("run", "lint", "--block", "node", "src/lib/broken.ts");
    const bad = lint();
    expect(bad).toMatchObject({ status: 1 });
    expect(bad.text).toContain("no-debugger");
    writeIn(dir, "src/lib/broken.ts", broken.replace("  debugger;\n", ""));
    const good = lint();
    expect(good).toMatchObject({ status: 0 });
  });

  test("one block's failure fails the verb, and the next block still runs", () => {
    const { dir, mise } = taskRepo();
    writeIn(dir, "src/lib/messy.ts", MESSY);
    const run = mise(
      "run",
      "format",
      "--check",
      "--block",
      "node",
      "--block",
      "infra",
      "src/lib/messy.ts",
      "infra",
    );
    expect(run).toMatchObject({ status: 1 });
    expect(run.text).toContain("-- node: oxfmt");
    expect(run.text).toContain("-- infra:");
  });
});
