// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Temp folders for tests that read and write files. Each is removed when its
// test finishes.
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { onTestFinished } from "vitest";

/** The repo's root, found from this file so a test runs the same from any project folder. */
export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

/**
 * A temp folder holding the files given, by path inside it.
 *
 * @returns The folder's absolute path.
 */
export const tempDir = (files: Readonly<Record<string, string | Uint8Array>> = {}): string => {
  // The real path: macOS's temp folder is under a symlink (/var -> /private/var), and a script
  // that checks it was run directly compares its own real path with the one it was given.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "markurtz-test-")));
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

/** A repo file's text, by its path from the repo's root, for copying into a temp folder. */
export const repoFile = (path: string): string => readFileSync(resolve(REPO, path), "utf8");

/**
 * Runs the rest of a test inside a folder, for code that reads paths relative to the working
 * folder. The folder before is restored when the test finishes.
 */
export const inDir = (dir: string): void => {
  const before = process.cwd();
  process.chdir(dir);
  onTestFinished(() => process.chdir(before));
};

/**
 * Runs git in a folder and gives what it printed, trimmed. Commits are never signed, whatever the
 * machine's own git config says; the author is the test identity every test file starts with.
 */
export const gitIn = (dir: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "commit.gpgsign=false", ...args], {
    cwd: dir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

/** Commits whatever is in a repo, changed or not, and gives the commit. */
export const commitAll = (dir: string, message: string): string => {
  gitIn(dir, "add", "-A");
  gitIn(dir, "commit", "-q", "--allow-empty", "-m", message);
  return gitIn(dir, "rev-parse", "HEAD");
};

/** A temp git repo holding the files given, every one tracked, with the test running inside it. */
export const tempRepo = (files: Readonly<Record<string, string | Uint8Array>> = {}): string => {
  const dir = tempDir(files);
  gitIn(dir, "init", "-q");
  gitIn(dir, "add", "-A");
  inDir(dir);
  return dir;
};

/** One entry of the workspace's list: `- folder`, quoted or not, with or without a comment after. */
const ENTRY = /^\s*-\s*(?:"([^"]*)"|'([^']*)'|([^\s#]+))\s*(?:#.*)?$/;

/**
 * The workspace's folders, as pnpm-workspace.yaml lists them under `packages:`, one `- folder` a
 * line (a trailing `/*` is each folder in that group; a `!folder` entry leaves that folder out),
 * with the root first. A file with no `packages:` lists the root alone.
 *
 * @throws When `packages:` is there but nothing under it can be read (a list on one line, a
 *   pattern other than a trailing `/*`): a copy would otherwise get no packages, and its
 *   commands would fail far from the cause.
 */
const workspaceDirs = (root: string): string[] => {
  const file = join(root, "pnpm-workspace.yaml");
  const lines = readFileSync(file, "utf8").split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith("packages:"));
  if (start < 0) return ["."];
  const listed: string[] = [];
  if (/^packages:\s*(#.*)?$/.test(lines[start] as string))
    for (const line of lines.slice(start + 1)) {
      // The next key ends the list; blank lines and comments sit inside it.
      if (/^[^\s#]/.test(line)) break;
      const entry = ENTRY.exec(line);
      if (entry) listed.push((entry[1] ?? entry[2] ?? entry[3]) as string);
    }
  if (listed.length === 0)
    throw new Error(`${file}: packages lists no folders, one "- folder" a line, that this reads`);
  const left = new Set(listed.filter((entry) => entry.startsWith("!")).map((e) => e.slice(1)));
  const dirs = listed
    .filter((entry) => entry !== "." && !entry.startsWith("!"))
    .flatMap((entry) => {
      if (!entry.includes("*")) return [entry];
      const group = entry.slice(0, -2);
      if (!entry.endsWith("/*") || group.includes("*"))
        throw new Error(`${file}: "${entry}" is not a folder or a folder's /*, all this reads`);
      // A group whose folder isn't there yet has no projects.
      if (!existsSync(join(root, group))) return [];
      return readdirSync(join(root, group), { withFileTypes: true })
        .filter((inside) => inside.isDirectory())
        .map((inside) => join(group, inside.name));
    });
  return [".", ...dirs.filter((dir) => !left.has(dir))];
};

/**
 * Gives a copy a node_modules of its own that reaches a project's installed packages: a real
 * folder holding a link to each package, to each package inside a scope and to each command in
 * .bin (a command finds its package from where it really is). The real folder itself is never
 * linked, and pnpm's own records and store (.modules.yaml, .pnpm) and the tools' caches are left
 * out. So a command in the copy that installs, removes or caches there changes only the copy's
 * links, never the checkout's node_modules, which would otherwise be left pointing into a temp
 * folder that is then removed.
 */
const linkPackages = (from: string, to: string): void => {
  // A project none of whose files are tracked has no folder in the copy yet.
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const name = entry.name;
    if (name.startsWith(".") && name !== ".bin") continue;
    if ((name === ".bin" || name.startsWith("@")) && entry.isDirectory()) {
      mkdirSync(join(to, name));
      for (const inner of readdirSync(join(from, name)))
        symlinkSync(join(from, name, inner), join(to, name, inner));
    } else symlinkSync(join(from, name), join(to, name));
  }
};

/**
 * A temp copy of a repo's tracked files (this one's unless told), with each project's installed
 * packages reachable from a node_modules of the copy's own (linkPackages), for running the mise
 * helpers as real commands. A tracked file missing from the working tree is left out, and a link
 * is copied as a link. The copy is a git repo with every file staged and no commit, so `HEAD`
 * names nothing there: a test that needs a commit makes one. Removed when the test finishes,
 * unless the caller gives the folder: a copy that several tests share is made in an empty folder
 * its file makes before them and removes after.
 *
 * @param root The repo to copy.
 * @param dir The empty folder to copy into.
 * @returns The copy's absolute path.
 */
export const repoCopy = (root = REPO, dir = tempDir()): string => {
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
    .split("\0")
    .filter(Boolean);
  for (const file of files) {
    const from = join(root, file);
    const stat = lstatSync(from, { throwIfNoEntry: false });
    if (!stat) continue;
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    if (stat.isSymbolicLink()) symlinkSync(readlinkSync(from), join(dir, file));
    else copyFileSync(from, join(dir, file));
  }
  for (const project of workspaceDirs(root))
    if (existsSync(join(root, project, "node_modules")))
      linkPackages(join(root, project, "node_modules"), join(dir, project, "node_modules"));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["add", "-A"], { cwd: dir });
  return dir;
};
