// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The stage lists ci.yml runs: which changed blocks each stage job fans out over, from the change
// filters that matched and the tasks each block has.
import { join, resolve } from "node:path";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { JOBS, SKIPS, main, readBlocks, stageLines } from "../../../../.github/scripts/blocks.mjs";
import { captureConsole } from "../../../helpers/console";
import { tempDir } from "../../../helpers/fs";

/** A task list as `mise tasks ls --json --hidden` gives it. */
const TASKS = [
  { name: "build", hide: false, source: "config.toml" },
  { name: "repo:lint", hide: false, source: "repo/lint" },
  { name: "repo:test", hide: false, source: "repo/test" },
  { name: "web:lint", hide: false, source: "web/lint" },
  { name: "web:scan", hide: false, source: "web/scan" },
  { name: "web:test", hide: false, source: "web/test" },
  { name: "web:build", hide: false, source: "web/build" },
  { name: "node:lint", hide: true, source: "node/lint" },
  { name: "docs:lint", hide: false, source: "docs/lint" },
  { name: "infra:lint", hide: false, source: "infra/lint" },
  { name: "infra:test", hide: false, source: "infra/test" },
  { name: "infra:build", hide: false, source: "infra/build" },
];

/** Task files: web's lint calls the node toolchain; docs' doesn't. */
const FILES: Record<string, string> = {
  "repo/lint": "lychee",
  "repo/test": "vitest",
  "web/lint": "mise run node:lint",
  "web/scan": "",
  "web/test": "",
  "web/build": "",
  "docs/lint": "markdownlint",
};
const read = (file: string): string => FILES[file] ?? "";

const lines = (args: string[]): Record<string, string[]> =>
  Object.fromEntries(
    stageLines(readBlocks(TASKS), args, read).map((line) => {
      const [job = "", list = "[]"] = line.split("=");
      return [job, JSON.parse(list) as string[]];
    }),
  );

describe("readBlocks", { tags: ["sanity"] }, () => {
  test("groups tasks by block, keeping hidden verbs out and every task file in", () => {
    const blocks = readBlocks(TASKS);
    expect([...blocks.keys()]).toEqual(["repo", "web", "node", "docs", "infra"]);
    expect(blocks.get("node")).toEqual({ verbs: new Set(), files: ["node/lint"] });
    expect(blocks.get("web")?.verbs).toEqual(new Set(["lint", "scan", "test", "build"]));
  });
});

describe("stageLines", { tags: ["sanity"] }, () => {
  test("one line per stage job, in order", () => {
    expect(Object.keys(lines([]))).toEqual(Object.keys(JOBS));
  });

  test("a changed block runs in each stage it has every verb for", () => {
    expect(lines(['["web"]'])).toEqual({
      quality: ["web"],
      security: ["web"],
      test: ["web"],
      build: ["web"],
      e2e: ["web"],
    });
    expect(lines(['["repo"]'])).toEqual({
      quality: ["repo"],
      security: [],
      test: ["repo"],
      build: [],
      e2e: [],
    });
  });

  test("all, or --all, marks every app block changed, sorted", () => {
    const every = {
      quality: ["docs", "infra", "repo", "web"],
      security: ["web"],
      test: ["infra", "repo", "web"],
    };
    expect(lines(['["all"]'])).toMatchObject(every);
    expect(lines(["--all", "[]"])).toMatchObject(every);
    expect(lines(["--all"])).toMatchObject(every);
  });

  test("a toolchain change marks the blocks whose tasks call it, and never runs alone", () => {
    expect(lines(['["node"]']).quality).toEqual(["web"]);
    expect(lines(["[]"]).quality).toEqual([]);
  });

  test("infra skips the build stage, and end to end until the nightly run", () => {
    for (const level of ["sanity", "regression"])
      expect(lines([`--level=${level}`, '["infra"]'])).toEqual({
        quality: ["infra"],
        security: [],
        test: ["infra"],
        build: [],
        e2e: [],
      });
    for (const level of ["nightly", "weekly"])
      expect(lines([`--level=${level}`, '["infra"]'])).toMatchObject({ build: [], e2e: ["infra"] });
    expect(lines(['["infra"]']).e2e).toEqual([]);
  });

  test("every skip names a stage job", () => {
    for (const job of Object.keys(SKIPS)) expect(Object.keys(JOBS)).toContain(job);
  });

  test("reads task files from disk by default", () => {
    const dir = tempDir({ "a/lint": "mise run t:lint\n", "b/lint": "none\n" });
    const blocks = readBlocks([
      { name: "a:lint", hide: false, source: join(dir, "a/lint") },
      { name: "b:lint", hide: false, source: join(dir, "b/lint") },
      { name: "t:lint", hide: true, source: join(dir, "b/lint") },
    ]);
    expect(stageLines(blocks, ['["t"]'])[0]).toBe('quality=["a"]');
  });
});

describe("the command line", { tags: ["sanity"] }, () => {
  test("prints each stage's line for this repo's tasks", () => {
    const printed = captureConsole();
    main(["--all"]);
    expect(printed.log.map((l) => l.split("=")[0])).toEqual(Object.keys(JOBS));
    expect(printed.log[0]).toMatch(/^quality=\[.*"repo".*\]$/);
  });
  test("runs its command line when node runs it as a script", async () => {
    const before = process.argv;
    process.argv = [process.execPath, resolve(".github/scripts/blocks.mjs"), "--all"];
    onTestFinished(() => {
      process.argv = before;
    });
    const printed = captureConsole();
    vi.resetModules();
    await import("../../../../.github/scripts/blocks.mjs");
    expect(printed.log).toHaveLength(Object.keys(JOBS).length);
  });
});
