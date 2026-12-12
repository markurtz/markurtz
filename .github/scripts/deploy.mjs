// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The production site's build, which workers.yml deploys to markurtz.com: the newest release's,
 * built in its own worktree, or main's while there is no release. Either way it ends in out/.
 *
 * Usage: node .github/scripts/deploy.mjs root
 *
 * @module
 */

import { execFileSync } from "node:child_process";
import { renameSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { addSummary } from "./summary.mjs";

/** The build output folder, which the site's Worker serves. */
export const OUT = "out";

/**
 * The newest release tag, skipping prereleases (a `-` in the version), or undefined.
 *
 * @param {string} tags `git tag --list 'v*' --sort=-v:refname`, newest first.
 */
export const newestRelease = (tags) =>
  tags
    .split("\n")
    .map((tag) => tag.trim())
    .find((tag) => tag && !tag.includes("-"));

/**
 * Runs a command, streaming its output, or returns its output when `capture` is set.
 *
 * @param {string} cmd The command.
 * @param {string[]} args Its arguments.
 * @param {{ cwd: string, capture?: boolean }} options Where it runs, and whether to return stdout.
 * @returns {string} Its output when captured, else "".
 */
export const sh = (cmd, args, { cwd, capture = false }) =>
  capture ? execFileSync(cmd, args, { cwd, encoding: "utf8" }) : (execFileSync(cmd, args, { cwd, stdio: "inherit" }), "");

/**
 * Builds the site's root into out/.
 *
 * @param {{ run?: typeof sh, cwd?: string, tmp?: string }} [options] How commands run (a test
 *   passes a fake), the checkout, and a scratch folder for the release's worktree.
 * @returns {string} What the root holds: a tag, or "main".
 */
export const buildRoot = ({ run = sh, cwd = process.cwd(), tmp = process.env.RUNNER_TEMP ?? "" } = {}) => {
  const tag = newestRelease(run("git", ["tag", "--list", "v*", "--sort=-v:refname"], { cwd, capture: true }));
  if (tag) {
    console.log(`The root holds ${tag}.`);
    const release = join(tmp, "release");
    run("git", ["worktree", "add", "--detach", release, tag], { cwd });
    for (const args of [["trust", "--yes"], ["run", "setup"], ["run", "build"]]) run("mise", args, { cwd: release });
    renameSync(join(release, OUT), join(cwd, OUT));
  } else {
    console.log("No release yet: the root holds main's build.");
    run("mise", ["run", "build"], { cwd });
  }
  const head = run("git", ["rev-parse", "--short", "HEAD"], { cwd, capture: true }).trim();
  addSummary([`- root: ${tag ?? `main (${head})`}`]);
  return tag ?? "main";
};

/**
 * The command line: `root` builds the site's root.
 *
 * @param {string[]} argv The arguments after the script.
 * @param {Parameters<typeof buildRoot>[0]} [options] Passed to buildRoot (a test's fakes).
 * @returns {number} The exit code.
 */
export const main = (argv, options) => {
  if (argv[0] !== "root") {
    console.error("usage: node .github/scripts/deploy.mjs root");
    return 2;
  }
  buildRoot(options);
  return 0;
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = main(process.argv.slice(2));
