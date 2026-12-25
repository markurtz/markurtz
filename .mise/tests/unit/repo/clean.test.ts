// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// @vitest-environment node
// repo:clean removes the tool caches; --all also hands over to node:clean, which removes every
// node_modules in the workspace.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { readIn } from "@markurtz/testing/fs";
import { runTask } from "@markurtz/testing/shell";

const FILES = {
  ".lycheecache": "x",
  ".rumdl_cache/a": "x",
  "coverage/repo/index.html": "x",
  "coverage/web/index.html": "x",
  ".cache/act/plan.log": "x",
  ".cache/act-caches/a": "x",
  "keep.md": "x",
};

describe("repo:clean", { tags: ["sanity"] }, () => {
  test("removes the tool caches and keeps every other file", () => {
    const run = runTask(".mise/tasks/repo/clean", { mise: {} }, { files: FILES });
    expect(run.code).toBe(0);
    expect(existsSync(join(run.dir, ".lycheecache"))).toBe(false);
    expect(existsSync(join(run.dir, ".rumdl_cache"))).toBe(false);
    // The repo tests' own coverage and act's logs go; another project's report and the
    // caches act saved, which cost a download to get back, stay.
    expect(existsSync(join(run.dir, "coverage/repo"))).toBe(false);
    expect(existsSync(join(run.dir, ".cache/act"))).toBe(false);
    expect(existsSync(join(run.dir, "coverage/web/index.html"))).toBe(true);
    expect(existsSync(join(run.dir, ".cache/act-caches/a"))).toBe(true);
    expect(existsSync(join(run.dir, "keep.md"))).toBe(true);
    expect(existsSync(join(run.dir, "mise.log"))).toBe(false);
  });

  test("--all also removes every node_modules", () => {
    const run = runTask(
      ".mise/tasks/repo/clean",
      { mise: {} },
      { env: { usage_all: "true" }, files: FILES },
    );
    expect(run.code).toBe(0);
    expect(readIn(run.dir, "mise.log")).toBe("run --quiet //:node:clean\n");
    expect(existsSync(join(run.dir, ".cache/act-caches"))).toBe(false);
  });
});

describe("node:clean", { tags: ["sanity"] }, () => {
  test("removes the root's and every project's node_modules, and nothing else", () => {
    const run = runTask(
      ".mise/tasks/node/clean",
      {},
      {
        files: {
          "node_modules/a/index.js": "x",
          "apps/web/node_modules/b/index.js": "x",
          "packages/icons/node_modules/c/index.js": "x",
          "tools/manage/node_modules/d/index.js": "x",
          "infra/node_modules/e/index.js": "x",
          "apps/web/src/main.ts": "x",
        },
      },
    );
    expect(run.code).toBe(0);
    for (const dir of [
      "node_modules",
      "apps/web/node_modules",
      "packages/icons/node_modules",
      "tools/manage/node_modules",
      "infra/node_modules",
    ]) {
      expect(existsSync(join(run.dir, dir))).toBe(false);
    }
    expect(existsSync(join(run.dir, "apps/web/src/main.ts"))).toBe(true);
  });
});
