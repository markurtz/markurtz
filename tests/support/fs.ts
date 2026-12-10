// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
// Temp folders for tests that read and write files (test pass N-035). Each is removed when its
// test finishes.
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { onTestFinished } from "vitest";

/**
 * A temp folder holding the files given, by path inside it.
 *
 * @returns The folder's absolute path.
 */
export const tempDir = (files: Readonly<Record<string, string | Uint8Array>> = {}): string => {
  const dir = mkdtempSync(join(tmpdir(), "markurtz-test-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  for (const [path, body] of Object.entries(files)) writeIn(dir, path, body);
  return dir;
};

/** Writes one file inside a folder, making its folders. */
export const writeIn = (dir: string, path: string, body: string | Uint8Array): void => {
  const file = join(dir, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
};

/** Reads one file inside a folder. */
export const readIn = (dir: string, path: string): string => readFileSync(join(dir, path), "utf8");

/** A repo file's text, for copying into a temp folder. */
export const repoFile = (path: string): string => readFileSync(path, "utf8");

/**
 * Runs the rest of a test inside a folder, for code that reads paths relative to the working
 * folder. The folder before is restored when the test finishes.
 */
export const inDir = (dir: string): void => {
  const before = process.cwd();
  process.chdir(dir);
  onTestFinished(() => process.chdir(before));
};

/** A temp git repo holding the files given, every one tracked, with the test running inside it. */
export const tempRepo = (files: Readonly<Record<string, string | Uint8Array>> = {}): string => {
  const dir = tempDir(files);
  const git = (...args: string[]): void => {
    execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  };
  git("init", "-q");
  git("add", "-A");
  inDir(dir);
  return dir;
};

/**
 * A temp copy of this repo's tracked files, with its node_modules linked in, for running the
 * mise helpers as real commands (integration map rows 10 and 11). Removed when the test finishes.
 *
 * @returns The copy's absolute path.
 */
export const repoCopy = (): string => {
  const dir = tempDir();
  const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
    .split("\0")
    .filter(Boolean);
  for (const file of files) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    copyFileSync(file, join(dir, file));
  }
  symlinkSync(resolve("node_modules"), join(dir, "node_modules"));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["add", "-A"], { cwd: dir });
  return dir;
};
