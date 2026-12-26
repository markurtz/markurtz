// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Temp folders and repos for tests, each gone once its test ends, and a copy of the whole repo.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, onTestFinished, test } from "vitest";
import {
  commitAll,
  gitIn,
  inDir,
  readIn,
  REPO,
  repoCopy,
  repoFile,
  tempDir,
  tempRepo,
  writeIn,
} from "../../src/fs";

/**
 * A small repo laid out as a pnpm workspace: tracked files, and installed packages git doesn't
 * track in the root and in some projects.
 */
const workspace = (): string => {
  const repo = tempRepo({
    "pnpm-workspace.yaml": [
      "packages:",
      '  - "."',
      "  # Libraries.",
      '  - "packages/*"',
      "  - tool",
      '  - "apps/*"',
      '  - "!packages/skipped"',
      "",
      "catalog:",
      "  dep: 1.0.0",
      "",
    ].join("\n"),
    "package.json": "{}\n",
    "packages/one/index.ts": "export {};\n",
    "tool/run.ts": "export {};\n",
    "other/file.txt": "x",
  });
  for (const project of [".", "packages/one", "packages/bare", "packages/skipped", "tool", "other"])
    writeIn(repo, `${project}/node_modules/dep/index.js`, "");
  writeIn(repo, "node_modules/@scope/inner/index.js", "");
  writeIn(repo, "node_modules/.bin/run", "#!/bin/sh\n");
  writeIn(repo, "node_modules/.modules.yaml", "layoutVersion: 5\n");
  writeIn(repo, "node_modules/.pnpm/dep/index.js", "");
  writeIn(repo, "untracked.txt", "u");
  return repo;
};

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

  test("gitIn runs git in a folder, and commitAll commits unsigned even where signing is on", () => {
    const dir = tempRepo({ "a.txt": "a" });
    // A machine that signs every commit, with a key that isn't there.
    gitIn(dir, "config", "commit.gpgsign", "true");
    gitIn(dir, "config", "user.signingkey", "none");
    const first = commitAll(dir, "first");
    expect(first).toMatch(/^[0-9a-f]{40}$/);
    expect(gitIn(dir, "log", "--format=%s")).toBe("first");
    // With nothing changed it still commits.
    expect(commitAll(dir, "second")).not.toBe(first);
  });

  test("tempRepo with no files is an empty repo", () => {
    tempRepo();
    expect(execFileSync("git", ["ls-files"], { encoding: "utf8" })).toBe("");
  });

  test("repoCopy copies the tracked files and reaches each project's packages through its own links", () => {
    const repo = workspace();
    const dir = repoCopy(repo);
    expect(readIn(dir, "pnpm-workspace.yaml")).toBe(readIn(repo, "pnpm-workspace.yaml"));
    expect(readIn(dir, "packages/one/index.ts")).toBe("export {};\n");
    // What git doesn't track stays behind, a project's installed packages aside.
    expect(existsSync(join(dir, "untracked.txt"))).toBe(false);
    for (const project of [".", "packages/one", "tool"]) {
      const modules = join(dir, project, "node_modules");
      expect(lstatSync(modules).isSymbolicLink()).toBe(false);
      expect(realpathSync(join(modules, "dep"))).toBe(
        realpathSync(join(repo, project, "node_modules/dep")),
      );
    }
    // A scope and the commands' folder are the copy's own too, each holding links.
    const scope = join(dir, "node_modules/@scope");
    expect(lstatSync(scope).isSymbolicLink()).toBe(false);
    expect(readdirSync(scope)).toEqual(["inner"]);
    expect(lstatSync(join(dir, "node_modules/.bin")).isSymbolicLink()).toBe(false);
    expect(realpathSync(join(dir, "node_modules/.bin/run"))).toBe(
      realpathSync(join(repo, "node_modules/.bin/run")),
    );
    // pnpm's own records and store stay out, so nothing in the copy can rewrite them.
    expect(existsSync(join(dir, "node_modules/.modules.yaml"))).toBe(false);
    expect(existsSync(join(dir, "node_modules/.pnpm"))).toBe(false);
    // A project with packages but no tracked file of its own still gets its folder and links.
    expect(realpathSync(join(dir, "packages/bare/node_modules/dep"))).toBe(
      realpathSync(join(repo, "packages/bare/node_modules/dep")),
    );
    // A folder the list leaves out, a group not there yet or a folder outside the list gets none.
    expect(existsSync(join(dir, "packages/skipped"))).toBe(false);
    expect(existsSync(join(dir, "apps"))).toBe(false);
    expect(existsSync(join(dir, "other/node_modules"))).toBe(false);
  });

  test("a repoCopy is a repo with every file staged and no commit yet", () => {
    const dir = repoCopy(workspace());
    const git = (...args: string[]) =>
      execFileSync("git", args, {
        cwd: dir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
    expect(git("ls-files").split("\n")).toContain("packages/one/index.ts");
    expect(git("status", "--porcelain")).toMatch(/^A {2}pnpm-workspace\.yaml$/m);
    expect(() => git("rev-parse", "--verify", "HEAD")).toThrow(/rev-parse/);
  });

  test.each([
    ["on one line", "packages: [apps/*]\n", /packages lists no folders/],
    ["with nothing under it", "packages:\ncatalog:\n  a: 1\n", /packages lists no folders/],
    ["with a nested pattern", "packages:\n  - tools/**\n", /"tools\/\*\*" is not a folder/],
    ["with a pattern mid-path", "packages:\n  - a/*/b\n", /"a\/\*\/b" is not a folder/],
  ])("repoCopy refuses a workspace list written %s, naming the file", (_, yaml, error) => {
    const repo = tempRepo({ "pnpm-workspace.yaml": yaml });
    expect(() => repoCopy(repo)).toThrow(error);
    expect(() => repoCopy(repo)).toThrow(join(repo, "pnpm-workspace.yaml"));
  });

  test("repoCopy reads a workspace list with Windows line ends, comments after entries and no last newline", () => {
    const repo = tempRepo({
      "pnpm-workspace.yaml": "packages:\r\n  - \".\"\r\n  - 'packages/*' # libraries\r\n  - tool",
      "a.txt": "a",
    });
    writeIn(repo, "packages/one/node_modules/dep/index.js", "");
    writeIn(repo, "tool/node_modules/dep/index.js", "");
    const dir = repoCopy(repo);
    expect(existsSync(join(dir, "packages/one/node_modules/dep"))).toBe(true);
    expect(existsSync(join(dir, "tool/node_modules/dep"))).toBe(true);
  });

  test("an install inside a repoCopy leaves the copied repo's own packages as they were", () => {
    const repo = workspace();
    const real = join(repo, "node_modules");
    const state = () => ({
      names: readdirSync(real),
      scope: readdirSync(join(real, "@scope")),
      record: readFileSync(join(real, ".modules.yaml"), "utf8"),
      command: readFileSync(join(real, ".bin/run"), "utf8"),
      dep: readdirSync(join(real, "dep")),
    });
    const before = state();
    const dir = repoCopy(repo);
    const modules = join(dir, "node_modules");
    // Checked before anything is changed: were the folder the repo's own, the steps below
    // would break it.
    expect(realpathSync(modules)).not.toBe(realpathSync(real));
    // What an install does there: relinks a package into its own store, replaces its commands
    // and its record, then drops a package.
    rmSync(join(modules, "dep"));
    mkdirSync(join(modules, ".pnpm/dep"), { recursive: true });
    symlinkSync(join(modules, ".pnpm/dep"), join(modules, "dep"));
    rmSync(join(modules, ".bin/run"));
    writeFileSync(join(modules, ".bin/run"), "#!/bin/sh\n");
    writeFileSync(join(modules, ".modules.yaml"), "layoutVersion: 0\n");
    rmSync(join(modules, "@scope"), { recursive: true });
    expect(state()).toEqual(before);
  });

  test("repoCopy leaves out a tracked file deleted from the working tree, and keeps a link a link", () => {
    const repo = tempRepo({ "kept.txt": "k", "gone.txt": "g", "pnpm-workspace.yaml": "" });
    symlinkSync("kept.txt", join(repo, "link.txt"));
    execFileSync("git", ["add", "-A"], { cwd: repo });
    rmSync(join(repo, "gone.txt"));
    const dir = repoCopy(repo);
    expect(readIn(dir, "kept.txt")).toBe("k");
    expect(existsSync(join(dir, "gone.txt"))).toBe(false);
    expect(readlinkSync(join(dir, "link.txt"))).toBe("kept.txt");
  });
});
