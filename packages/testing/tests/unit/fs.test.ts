// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Temp folders and repos for tests, each gone once its test ends, and a copy of the whole repo.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readlinkSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, onTestFinished, test } from "vitest";
import { inDir, readIn, REPO, repoCopy, repoFile, tempDir, tempRepo, writeIn } from "../../src/fs";

describe("fs", { tags: ["sanity"] }, () => {
  test("tempDir holds the files given, and writeIn and readIn work inside it", () => {
    const dir = tempDir({ "a/b.txt": "b", "c.bin": new Uint8Array([104, 105]) });
    writeIn(dir, "d/e/f.txt", "f");
    expect(readIn(dir, "a/b.txt")).toBe("b");
    expect(readIn(dir, "c.bin")).toBe("hi");
    expect(readIn(dir, "d/e/f.txt")).toBe("f");
  });

  test("the folder is gone once its test ends", () => {
    // Registered before tempDir's own clean-up, so it runs after it.
    let dir = "";
    onTestFinished(() => {
      expect(dir).not.toBe("");
      expect(existsSync(dir)).toBe(false);
    });
    dir = tempDir({ "a.txt": "a" });
    expect(existsSync(dir)).toBe(true);
  });

  test("tempDir gives the folder's real path, as macOS keeps its temp folder under a symlink", () => {
    const dir = tempDir();
    expect(realpathSync(dir)).toBe(dir);
  });

  test("REPO is the root, and repoFile reads from it whatever the working folder", () => {
    expect(existsSync(join(REPO, "pnpm-workspace.yaml"))).toBe(true);
    inDir(tempDir());
    expect(repoFile("pnpm-workspace.yaml")).toContain("packages:");
  });

  test("tempRepo tracks every file and runs the test inside it", () => {
    const dir = tempRepo({ "a.txt": "a" });
    expect(realpathSync(process.cwd())).toBe(realpathSync(dir));
    expect(execFileSync("git", ["ls-files"], { encoding: "utf8" })).toBe("a.txt\n");
  });

  test("tempRepo with no files is an empty repo", () => {
    tempRepo();
    expect(execFileSync("git", ["ls-files"], { encoding: "utf8" })).toBe("");
  });

  test(
    "repoCopy copies the tracked files and links each project's packages",
    { timeout: 60_000 },
    () => {
      const dir = repoCopy();
      expect(readIn(dir, "pnpm-workspace.yaml")).toBe(repoFile("pnpm-workspace.yaml"));
      expect(lstatSync(join(dir, "node_modules")).isSymbolicLink()).toBe(true);
      expect(lstatSync(join(dir, "packages/testing/node_modules")).isSymbolicLink()).toBe(true);
    },
  );

  test(
    "repoCopy leaves out a tracked file deleted from the working tree, and keeps a link a link",
    { timeout: 60_000 },
    () => {
      const repo = tempRepo({ "kept.txt": "k", "gone.txt": "g", "pnpm-workspace.yaml": "" });
      symlinkSync("kept.txt", join(repo, "link.txt"));
      execFileSync("git", ["add", "-A"], { cwd: repo });
      rmSync(join(repo, "gone.txt"));
      const dir = repoCopy(repo);
      expect(readIn(dir, "kept.txt")).toBe("k");
      expect(existsSync(join(dir, "gone.txt"))).toBe(false);
      expect(readlinkSync(join(dir, "link.txt"))).toBe("kept.txt");
    },
  );
});
