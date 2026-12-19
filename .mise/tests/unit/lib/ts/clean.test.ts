// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// ts:clean removes the paths a project names (dist and coverage when it names none); --all also
// removes the project's own node_modules.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { runTask } from "@markurtz/testing/shell";

const TASK = ".mise/lib/ts/clean.sh";
const FILES = {
  "dist/a.js": "x",
  "coverage/b.json": "x",
  ".astro/c": "x",
  "node_modules/d/index.js": "x",
  "src/e.ts": "x",
};
const there = (dir: string, path: string): boolean => existsSync(join(dir, path));

describe("ts:clean", { tags: ["sanity"] }, () => {
  test("with no paths, removes dist and coverage, and keeps node_modules", () => {
    const run = runTask(TASK, {}, { files: FILES });
    expect(run.code).toBe(0);
    expect(there(run.dir, "dist")).toBe(false);
    expect(there(run.dir, "coverage")).toBe(false);
    expect(there(run.dir, ".astro")).toBe(true);
    expect(there(run.dir, "node_modules")).toBe(true);
    expect(there(run.dir, "src/e.ts")).toBe(true);
  });

  test("removes the paths it is given, and with --all the project's node_modules", () => {
    const run = runTask(TASK, {}, { args: [".astro"], env: { usage_all: "true" }, files: FILES });
    expect(run.code).toBe(0);
    expect(there(run.dir, ".astro")).toBe(false);
    expect(there(run.dir, "dist")).toBe(true);
    expect(there(run.dir, "node_modules")).toBe(false);
    expect(there(run.dir, "src/e.ts")).toBe(true);
  });
});
